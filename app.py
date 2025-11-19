import os
import glob
import sqlite3
import threading
from datetime import datetime

import cv2
import numpy as np
from PIL import Image
from flask import (
    Flask, render_template, request, jsonify,
    redirect, url_for, flash, session
)
from werkzeug.security import generate_password_hash, check_password_hash

# ====== PATH CONFIG ======
BASE_DIR = os.path.abspath(os.path.dirname(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
MODEL_DIR = os.path.join(BASE_DIR, "model")
DB_PATH = os.path.join(BASE_DIR, "database.db")
MODEL_PATH = os.path.join(MODEL_DIR, "Trainer.yml")

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(MODEL_DIR, exist_ok=True)

# ====== FLASK APP ======
app = Flask(__name__)
app.secret_key = os.environ.get("SECRET_KEY", "dev-secret-key")

# ====== ADMIN CREDENTIALS ======
ADMIN_USERNAME = os.environ.get("ADMIN_USERNAME", "admin")
_default_plain = os.environ.get("ADMIN_PASSWORD_PLAIN", "Cakra@123")
ADMIN_PASSWORD_HASH = os.environ.get("ADMIN_PASSWORD_HASH", generate_password_hash(_default_plain))

def login_required(view_func):
    def wrapper(*args, **kwargs):
        if not session.get("admin_logged_in"):
            return redirect(url_for("admin_login"))
        return view_func(*args, **kwargs)
    wrapper.__name__ = view_func.__name__
    return wrapper

# ====== OpenCV SETUP ======
def get_cascade_path():
    try:
        return os.path.join(cv2.data.haarcascades, "haarcascade_frontalface_default.xml")
    except Exception:
        return "haarcascade_frontalface_default.xml"

CASCADE_FILE = get_cascade_path()
if not os.path.isfile(CASCADE_FILE):
    raise RuntimeError(f"Cascade tidak ditemukan: {CASCADE_FILE}")

detector = cv2.CascadeClassifier(CASCADE_FILE)

if not hasattr(cv2, "face"):
    raise RuntimeError("cv2.face tidak tersedia. Install di venv aktif:\npython -m pip install opencv-contrib-python")

# LBPH param stabil
recognizer = cv2.face.LBPHFaceRecognizer_create(1, 8, 8, 8)

model_loaded = False
model_lock = threading.Lock()

# Threshold & voting
LBPH_CONF_THRESHOLD = float(os.environ.get("LBPH_CONF_THRESHOLD", "65"))
VOTE_MIN_SHARE = float(os.environ.get("VOTE_MIN_SHARE", "0.5"))
MIN_VALID_FRAMES = int(os.environ.get("MIN_VALID_FRAMES", "2"))

# ====== DB ======
def db_connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def db_init():
    with db_connect() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS patients (
                nik INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                dob TEXT NOT NULL,     -- DD-MM-YYYY
                address TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        """)
        conn.commit()
db_init()

# ====== UTIL ======
def calculate_age(dob_str: str) -> str:
    try:
        dt = datetime.strptime(dob_str.strip(), "%d-%m-%Y")
        today = datetime.now()
        age = today.year - dt.year - ((today.month, today.day) < (dt.month, dt.day))
        return f"{age} Tahun"
    except Exception:
        return "N/A"

def list_existing_samples(nik: int) -> int:
    return len(glob.glob(os.path.join(DATA_DIR, f"*.{nik}.*.jpg")))

def bytes_to_bgr(image_bytes: bytes):
    np_data = np.frombuffer(image_bytes, np.uint8)
    return cv2.imdecode(np_data, cv2.IMREAD_COLOR)

def is_blurry(gray_roi, thr: float = 80.0) -> bool:
    fm = cv2.Laplacian(gray_roi, cv2.CV_64F).var()
    return fm < thr

def preprocess_roi(gray_roi):
    roi = cv2.resize(gray_roi, (200, 200), interpolation=cv2.INTER_CUBIC)
    roi = cv2.equalizeHist(roi)
    return roi

def center_fallback_crop(gray):
    h, w = gray.shape[:2]
    side = max(60, int(min(h, w) * 0.6))
    cx, cy = w // 2, h // 2
    x = max(0, cx - side // 2)
    y = max(0, cy - side // 2)
    if x + side > w: x = w - side
    if y + side > h: y = h - side
    x = max(0, x); y = max(0, y)
    return gray[y:y+side, x:x+side]

def save_face_images_from_frame(img_bgr, name: str, nik: int, idx: int) -> int:
    """
    Simpan 1 gambar:
    - Coba deteksi wajah (cascade dilonggarkan).
    - Jika tidak ketemu, fallback crop tengah.
    - Blur threshold dilonggarkan agar lebih banyak frame diterima.
    """
    try:
        gray = cv2.cvtColor(img_bgr, cv2.COLOR_BGR2GRAY)
    except Exception:
        return 0

    # Haar dilonggarkan
    faces = detector.detectMultiScale(
        gray,
        scaleFactor=1.05,
        minNeighbors=3,
        minSize=(60, 60)
    )

    if len(faces) > 0:
        (x, y, w, h) = max(faces, key=lambda r: r[2] * r[3])
        crop = gray[y:y+h, x:x+w]
        blur_thr = 40.0
    else:
        crop = center_fallback_crop(gray)
        blur_thr = 25.0

    if crop.size == 0:
        return 0

    if is_blurry(crop, blur_thr):
        # Tetap simpan tapi setelah equalize (biar ada data) — opsional:
        # return 0   # kalau mau menolak yang blur, uncomment
        pass

    out_path = os.path.join(DATA_DIR, f"{name}.{nik}.{idx}.jpg")
    cv2.imwrite(out_path, crop)
    return 1

def augment_img(img):
    """Augment grayscale numpy img: flip/bright/rotate kecil."""
    out = img.copy()
    # equalize sedikit
    out = cv2.equalizeHist(out)
    # brightness/contrast ringan
    out = cv2.convertScaleAbs(out, alpha=1.0, beta=10)
    # rotate kecil
    h, w = out.shape[:2]
    M = cv2.getRotationMatrix2D((w//2, h//2), 5, 1.0)
    out = cv2.warpAffine(out, M, (w, h), borderMode=cv2.BORDER_REFLECT_101)
    return out

def ensure_min_samples(name: str, nik: int, min_count: int = 20) -> int:
    """
    Pastikan minimal min_count file untuk NIK tersebut.
    Jika kurang, buat hasil augmentasi dari file yang ada.
    Return: jumlah file yang ditambahkan.
    """
    pattern = os.path.join(DATA_DIR, f"{name}.{nik}.*.jpg")
    files = sorted(glob.glob(pattern), key=lambda p: int(os.path.splitext(p)[0].split(".")[-1]))
    saved = len(files)
    if saved == 0:
        return 0

    next_idx = int(os.path.splitext(files[-1])[0].split(".")[-1]) + 1
    added = 0
    src_imgs = [cv2.imread(p, cv2.IMREAD_GRAYSCALE) for p in files if os.path.isfile(p)]
    src_imgs = [im for im in src_imgs if im is not None and im.size > 0]
    if not src_imgs:
        return 0

    i = 0
    while saved + added < min_count:
        base = src_imgs[i % len(src_imgs)]
        aug = augment_img(base)
        out_path = os.path.join(DATA_DIR, f"{name}.{nik}.{next_idx}.jpg")
        cv2.imwrite(out_path, aug)
        next_idx += 1
        added += 1
        i += 1
    return added

def get_images_and_labels():
    faces, ids = [], []
    for fname in os.listdir(DATA_DIR):
        if not fname.lower().endswith(".jpg"):
            continue
        fpath = os.path.join(DATA_DIR, fname)
        try:
            pil = Image.open(fpath).convert("L")
            img_np = np.array(pil, "uint8")
            parts = fname.split(".")  # name.NIK.count.jpg
            if len(parts) < 4:
                continue
            img_np = preprocess_roi(img_np)
            ids.append(int(parts[1]))
            faces.append(img_np)
        except Exception as e:
            print("Skip:", fpath, e)
    return faces, ids

def train_model_blocking():
    faces, ids = get_images_and_labels()
    if not faces:
        return False, "Tidak ada data untuk training!"
    try:
        recognizer.train(faces, np.array(ids))
        recognizer.save(MODEL_PATH)
        return True, "Training selesai."
    except Exception as e:
        return False, f"Error training: {e}"

def load_model_if_exists():
    global model_loaded
    if os.path.isfile(MODEL_PATH):
        try:
            recognizer.read(MODEL_PATH)
            model_loaded = True
            return True
        except Exception as e:
            print("Gagal load model:", e)
            model_loaded = False
            return False
    return False

def retrain_after_change():
    global model_loaded
    with model_lock:
        jpgs = [f for f in os.listdir(DATA_DIR) if f.lower().endswith(".jpg")]
        if not jpgs:
            if os.path.isfile(MODEL_PATH):
                try:
                    os.remove(MODEL_PATH)
                except Exception as e:
                    print("Gagal hapus model:", e)
            model_loaded = False
            return True, "Semua data dihapus. Model direset."
        ok, msg = train_model_blocking()
        if ok:
            try:
                recognizer.read(MODEL_PATH)
                model_loaded = True
            except Exception as e:
                model_loaded = False
                return False, f"Model tersimpan tetapi gagal dimuat: {e}"
        return ok, msg

# Load model at startup
load_model_if_exists()

# ====== ROUTES ======
@app.get("/")
def index():
    return render_template("user.html", active_page="home")

@app.get("/user/register")
def user_register():
    return render_template("user.html", active_page="daftar")

@app.get("/user/recognize")
def user_recognize():
    return render_template("user.html", active_page="verif")

@app.get("/admin/login")
def admin_login():
    return render_template("admin_login.html")

@app.post("/admin/login")
def admin_login_post():
    username = request.form.get("username", "")
    password = request.form.get("password", "")
    if username == ADMIN_USERNAME and check_password_hash(ADMIN_PASSWORD_HASH, password):
        session["admin_logged_in"] = True
        session["admin_name"] = username
        return redirect(url_for("admin_dashboard"))
    flash("Username atau password salah.", "danger")
    return redirect(url_for("admin_login"))

@app.get("/admin/logout")
def admin_logout():
    session.clear()
    return redirect(url_for("admin_login"))

@app.get("/admin")
@login_required
def admin_dashboard():
    with db_connect() as conn:
        rows = conn.execute("SELECT nik, name, dob, address, created_at FROM patients ORDER BY created_at DESC").fetchall()
    data_count = len([f for f in os.listdir(DATA_DIR) if f.lower().endswith(".jpg")])
    return render_template(
        "admin_dashboard.html",
        patients=rows,
        model_loaded=model_loaded,
        data_count=data_count,
        admin_name=session.get("admin_name", "Admin")
    )

# ====== API: REGISTER ======
@app.post("/api/register")
def api_register():
    nik_str = request.form.get("nik", "").strip()
    name = (request.form.get("nama") or request.form.get("name") or "").strip()
    dob = (request.form.get("ttl") or request.form.get("dob") or "").strip()
    address = (request.form.get("alamat") or request.form.get("address") or "").strip()
    files = request.files.getlist("files[]")

    if not (nik_str and name and dob and address):
        return jsonify(ok=False, msg="Semua field wajib diisi."), 400
    try:
        nik = int(nik_str)
    except ValueError:
        return jsonify(ok=False, msg="NIK harus angka."), 400
    try:
        datetime.strptime(dob.strip(), "%d-%m-%Y")
    except Exception:
        return jsonify(ok=False, msg="Format tanggal lahir salah. Gunakan DD-MM-YYYY."), 400
    if not files:
        return jsonify(ok=False, msg="Tidak ada gambar dari webcam."), 400

    now_iso = datetime.now().isoformat(timespec="seconds")
    with db_connect() as conn:
        conn.execute("""
            INSERT INTO patients(nik, name, dob, address, created_at)
            VALUES(?, ?, ?, ?, ?)
            ON CONFLICT(nik) DO UPDATE SET name=excluded.name, dob=excluded.dob, address=excluded.address
        """, (nik, name, dob, address, now_iso))
        conn.commit()

    existing = list_existing_samples(nik)
    next_idx = existing + 1
    saved_total = 0
    for f in files:
        try:
            img = bytes_to_bgr(f.read())
            if img is None:
                continue
            saved = save_face_images_from_frame(img, name, nik, next_idx + saved_total)
            saved_total += saved
            if saved_total >= 20:
                break
        except Exception as e:
            print("Gagal proses frame:", e)

    # Pastikan minimal 20 file — augment/pad bila perlu
    added = 0
    try:
        if saved_total < 20:
            added = ensure_min_samples(name, nik, 20)
            saved_total += added
    except Exception as e:
        print("Pad samples error:", e)

    ok, msg = retrain_after_change()
    return jsonify(ok=True, msg=f"Register OK. Tersimpan: {saved_total} image (tambah {added}). {msg}")

# ====== API: RECOGNIZE ======
@app.post("/api/recognize")
def api_recognize():
    if not model_loaded or not os.path.isfile(MODEL_PATH):
        return jsonify(ok=False, msg="Model belum tersedia. Silakan register dulu."), 400

    files = request.files.getlist("files[]")
    if not files:
        return jsonify(ok=False, msg="Tidak ada gambar yang dikirim."), 400

    preds = []  # (nik, conf)
    for f in files:
        try:
            img = bytes_to_bgr(f.read())
            if img is None:
                continue
            gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            faces = detector.detectMultiScale(gray, 1.05, 3, minSize=(60, 60))
            if len(faces) == 0:
                # fallback center
                roi_raw = center_fallback_crop(gray)
            else:
                (x, y, w, h) = max(faces, key=lambda r: r[2] * r[3])
                roi_raw = gray[y:y+h, x:x+w]
            if is_blurry(roi_raw, 40.0):
                pass
            roi = preprocess_roi(roi_raw)
            Id_pred, conf = recognizer.predict(roi)
            preds.append((int(Id_pred), float(conf)))
        except Exception as e:
            print("Error predict:", e)

    if not preds:
        return jsonify(ok=True, found=False, msg="Tidak ada wajah terdeteksi.")

    from collections import Counter
    votes = Counter([p[0] for p in preds])
    top_nik, top_votes = votes.most_common(1)[0]
    vote_share = top_votes / len(preds)

    confs_for_top = [c for (n, c) in preds if n == top_nik]
    if not confs_for_top:
        return jsonify(ok=True, found=False, msg="Tidak dikenali.")

    median_conf = float(np.median(confs_for_top))
    if vote_share < VOTE_MIN_SHARE or len(confs_for_top) < MIN_VALID_FRAMES or median_conf >= LBPH_CONF_THRESHOLD:
        return jsonify(ok=True, found=False, msg="Tidak dikenali.")

    with db_connect() as conn:
        row = conn.execute(
            "SELECT nik, name, dob, address FROM patients WHERE nik = ?",
            (top_nik,)
        ).fetchone()

    if not row:
        return jsonify(ok=True, found=False, msg="Tidak dikenali.")

    confidence_percent = int(max(0, min(100, 100 - median_conf)))
    age = calculate_age(row["dob"])
    return jsonify(
        ok=True, found=True,
        nik=row["nik"], name=row["name"], dob=row["dob"], address=row["address"],
        age=age, confidence=confidence_percent
    )

# ====== ADMIN: RETRAIN ======
@app.post("/admin/retrain")
@login_required
def admin_retrain():
    ok, msg = retrain_after_change()
    flash(("Retrain sukses." if ok else f"Retrain gagal: {msg}"), "success" if ok else "danger")
    return redirect(url_for("admin_dashboard"))

# ====== ADMIN: DELETE PER-NIK ======
@app.post("/admin/patient/<int:nik>/delete")
@login_required
def admin_delete_patient(nik: int):
    with db_connect() as conn:
        conn.execute("DELETE FROM patients WHERE nik = ?", (nik,))
        conn.commit()
    removed = 0
    for path in glob.glob(os.path.join(DATA_DIR, f"*.{nik}.*.jpg")):
        try:
            os.remove(path)
            removed += 1
        except Exception as e:
            print("Gagal hapus file:", path, e)
    ok, msg = retrain_after_change()
    flash(f"Hapus NIK {nik}: {removed} file dihapus. {msg}", "success" if ok else "danger")
    return redirect(url_for("admin_dashboard"))

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=True)