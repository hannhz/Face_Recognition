async function startCamera(videoEl) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
  videoEl.srcObject = stream;
  await new Promise(res => videoEl.onloadedmetadata = res);
  return stream;
}

function drawToCanvas(video, canvas) {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return null;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(video, 0, 0, w, h);
  return canvas;
}

function canvasToBlob(canvas, mime="image/jpeg", quality=0.9) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob); else reject(new Error("Gagal membuat blob"));
    }, mime, quality);
  });
}

async function captureFrames(video, canvas, total=10, intervalMs=150, onProgress=null) {
  const out = [];
  for (let i=1; i<=total; i++) {
    const c = drawToCanvas(video, canvas);
    if (!c) throw new Error("Webcam belum siap.");
    const blob = await canvasToBlob(c, "image/jpeg", 0.9);
    out.push(blob);
    if (onProgress) onProgress(i, total);
    if (i < total) await new Promise(r => setTimeout(r, intervalMs));
  }
  return out;
}