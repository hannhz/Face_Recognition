# Web Face Recognition (User/Admin) — Setup

Ikuti langkah ini PERSIS:

1) Buka PowerShell di folder proyek ini:
   - Set-Location 'E:\2. College\Sem 5 - AIAIAI\web-face'

2) Buat virtual environment baru (bersih):
   - if (Test-Path '.\.venv') { Remove-Item -Recurse -Force '.\.venv' }
   - python -m venv .venv

3) Aktifkan venv:
   - .\.venv\Scripts\Activate.ps1
   - Jika ada error policy:
     - Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
     - .\.venv\Scripts\Activate.ps1

4) Upgrade pip (cara yang benar):
   - python -m pip install --upgrade pip

5) Install dependensi:
   - python -m pip install -r .\requirements.txt

6) Jalankan aplikasi:
   - python .\app.py

7) Buka browser ke:
   - User Register:   http://127.0.0.1:5000/user/register
   - User Recognize:  http://127.0.0.1:5000/user/recognize
   - Admin Dashboard: http://127.0.0.1:5000/admin

Catatan:
- Pastikan webcam tidak dipakai aplikasi lain (Zoom/Teams/OBS).
- Minimal 1 pasien terdaftar agar Recognize berfungsi.
- Training model dilakukan otomatis setelah registrasi beres; Admin juga bisa retrain dari dashboard.