// ===== USER JS — Overlay Merah Saja (tanpa deteksi), ON-only =====

let streamDaftar = null;
let streamVerif = null;
let overlayLoopDaftar = null;
let overlayLoopVerif = null;

const qs = (s)=>document.querySelector(s);
const qsa=(s)=>Array.from(document.querySelectorAll(s));

(function injectStyles(){
  const css=`
  .webcam-box{position:relative!important}
  .webcam-box video{position:relative;z-index:1}
  .overlay-canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:10000;display:none}
  .quality-indicator{position:absolute;left:8px;top:8px;padding:4px 10px;border-radius:10px;font-size:.75rem;font-weight:700;color:#fff;background:#dc3545;z-index:10001;font-family:system-ui,Arial,sans-serif}
  .align-tip{position:absolute;bottom:10px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.55);color:#fff;font-size:.72rem;padding:5px 12px;border-radius:999px;font-weight:700;z-index:10001;font-family:system-ui,Arial,sans-serif}
  .cam-toggle{border:none;border-radius:999px;font-weight:800;letter-spacing:.3px;padding:8px 18px;min-width:100px;transition:.15s;font-size:.9rem;cursor:pointer}
  .cam-toggle.on{background:#198754;color:#fff;box-shadow:0 4px 14px rgba(25,135,84,.35)}
  .cam-toggle.off{background:#dc3545;color:#fff;box-shadow:0 4px 14px rgba(220,53,69,.35)}
  .btn-disabled{opacity:.45;filter:grayscale(.6);cursor:not-allowed!important}
  `;
  const st=document.createElement('style'); st.textContent=css; document.head.appendChild(st);
})();

// Simple popup/busy (dipertahankan)
function showPopup(message, { title='Informasi', okText='OK', onOk=null } = {}) {
  const old = qs('.ui-mask'); if (old) old.remove();
  const mask = document.createElement('div'); mask.className='ui-mask'; Object.assign(mask.style,{position:'fixed',inset:'0',background:'rgba(0,0,0,.55)',display:'flex',alignItems:'center',justifyContent:'center',zIndex:'99999'});
  const card = document.createElement('div'); Object.assign(card.style,{background:'#fff',borderRadius:'14px',boxShadow:'0 12px 36px rgba(0,0,0,.2)',padding:'18px',width:'min(92%,520px)',maxWidth:'520px',fontFamily:'system-ui,Arial,sans-serif'});
  const h = document.createElement('div'); h.textContent=title; Object.assign(h.style,{fontWeight:'700',marginBottom:'8px',fontSize:'18px',color:'#223'});
  const b = document.createElement('div'); b.textContent=message; Object.assign(b.style,{whiteSpace:'pre-wrap',color:'#334',lineHeight:'1.45'});
  const actions = document.createElement('div'); Object.assign(actions.style,{display:'flex',justifyContent:'flex-end',gap:'8px',marginTop:'14px'});
  const btn = document.createElement('button'); btn.textContent=okText; Object.assign(btn.style,{background:'#345B58',color:'#fff',border:'none',borderRadius:'10px',padding:'8px 14px',fontWeight:'600',cursor:'pointer'});
  btn.onclick=()=>{ mask.remove(); if(typeof onOk==='function') onOk(); };
  actions.appendChild(btn); card.appendChild(h); card.appendChild(b); card.appendChild(actions); mask.appendChild(card);
  mask.addEventListener('click',e=>{ if(e.target===mask) btn.click(); });
  document.body.appendChild(mask);
}

let __busy;
function ensureBusy(){ if(__busy) return __busy;
  const m=document.createElement('div'); m.className='busy-mask'; Object.assign(m.style,{position:'fixed',inset:'0',background:'rgba(0,0,0,.35)',display:'none',alignItems:'center',justifyContent:'center',zIndex:'99998'});
  const c=document.createElement('div'); Object.assign(c.style,{background:'#fff',borderRadius:'12px',boxShadow:'0 8px 26px rgba(0,0,0,.18)',padding:'16px 18px',width:'min(92%,420px)'});
  c.innerHTML=`<div class="busy-title" id="busy-text" style="font-weight:700;color:#223;margin:0 0 10px">Memproses...</div>
  <div class="progress" style="height:10px;background:#eaf2ff;border-radius:999px;overflow:hidden"><div class="bar" id="busy-bar" style="height:10px;width:0;background:linear-gradient(90deg,#0d6efd,#60a8ff)"></div></div>
  <div class="busy-note" id="busy-note" style="margin-top:8px;color:#0d6efd;font-weight:700">Jangan bergerak</div>`;
  m.appendChild(c); document.body.appendChild(m); __busy=m; return m;
}
function showBusy(t='Memproses...', note='Jangan bergerak', pct=0){ ensureBusy(); setBusyText(t); setBusyNote(note); setBusyPct(pct); __busy.style.display='flex'; }
function hideBusy(){ if(__busy) __busy.style.display='none'; }
function setBusyText(t){ const el=qs('#busy-text'); if(el) el.textContent=t; }
function setBusyNote(t){ const el=qs('#busy-note'); if(el) el.textContent=t; }
function setBusyPct(p){ const el=qs('#busy-bar'); if(el) el.style.width=Math.max(0,Math.min(100,p))+'%'; }

// ===== Overlay (merah saja) =====
function ensureOverlay(which){
  const video=qs(which==='daftar'?'#video-daftar':'#video-verif');
  if(!video||!video.parentElement) return null;
  const wrap=video.parentElement;
  if(getComputedStyle(wrap).position==='static') wrap.style.position='relative';

  let canvas=qs(which==='daftar'?'#overlay-daftar':'#overlay-verif');
  if(!canvas){
    canvas=document.createElement('canvas');
    canvas.id=which==='daftar'?'overlay-daftar':'overlay-verif';
    canvas.className='overlay-canvas';
    wrap.appendChild(canvas);
  }
  let chip=qs(which==='daftar'?'#quality-daftar':'#quality-verif');
  if(!chip){
    chip=document.createElement('div');
    chip.id=which==='daftar'?'quality-daftar':'quality-verif';
    chip.className='quality-indicator';
    wrap.appendChild(chip);
  }
  let tip=qs(which==='daftar'?'#tip-daftar':'#tip-verif');
  if(!tip){
    tip=document.createElement('div');
    tip.id=which==='daftar'?'tip-daftar':'tip-verif';
    tip.className='align-tip';
    tip.textContent='Posisikan wajah di dalam kotak';
    wrap.appendChild(tip);
  }
  wrap.appendChild(canvas); wrap.appendChild(chip); wrap.appendChild(tip);
  return canvas;
}
function setOverlayVisible(which, visible){
  const canvas=qs(which==='daftar'?'#overlay-daftar':'#overlay-verif');
  if(canvas) canvas.style.display=visible?'block':'none';
}
function setChipText(which, isOn){
  const chip=qs(which==='daftar'?'#quality-daftar':'#quality-verif');
  if(chip) chip.textContent = isOn ? 'Arahkan wajah di dalam kotak' : 'Kamera mati';
}
function getDisplayedSize(video){
  const r=video.getBoundingClientRect();
  let w=Math.round(r.width), h=Math.round(r.height);
  if(!w||!h){ w=video.clientWidth; h=video.clientHeight; }
  if(!w||!h){ const p=video.parentElement; if(p){ w=p.clientWidth; h=p.clientHeight; } }
  return { w, h };
}
function computeBoxDims(w,h){
  const landscape=w>=h;
  const bw=Math.round(w*(landscape?0.65:0.78));
  const bh=Math.round(h*(landscape?0.78:0.56));
  const bx=Math.round((w-bw)/2);
  const by=Math.round((h-bh)/2);
  return { x:bx,y:by,w:bw,h:bh };
}
function drawRedBox(ctx, box){
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  ctx.fillStyle="rgba(0,0,0,0.35)";
  ctx.beginPath(); ctx.rect(0,0,ctx.canvas.width,ctx.canvas.height); ctx.rect(box.x+3,box.y+3,box.w-6,box.h-6);
  try{ ctx.fill('evenodd'); }catch{ ctx.save(); ctx.globalCompositeOperation='destination-out'; ctx.fill(); ctx.restore(); }
  ctx.lineWidth=6; ctx.strokeStyle='#dc3545'; ctx.setLineDash([16,14]);
  ctx.beginPath(); ctx.rect(box.x,box.y,box.w,box.h); ctx.stroke(); ctx.setLineDash([]);
}
function startOverlayLoop(which){
  const video=qs(which==='daftar'?'#video-daftar':'#video-verif');
  const canvas=ensureOverlay(which); if(!canvas) return;
  setOverlayVisible(which, true); setChipText(which, true);

  const loop=()=>{
    if((which==='daftar'&&!streamDaftar)||(which==='verif'&&!streamVerif)) return;
    const { w,h }=getDisplayedSize(video);
    if(w&&h){
      if(canvas.width!==w) canvas.width=w;
      if(canvas.height!==h) canvas.height=h;
      const ctx=canvas.getContext('2d');
      const box=computeBoxDims(w,h);
      drawRedBox(ctx, box);
    }
    const id=requestAnimationFrame(loop);
    if(which==='daftar') overlayLoopDaftar=id; else overlayLoopVerif=id;
  };
  if(which==='daftar' && overlayLoopDaftar) cancelAnimationFrame(overlayLoopDaftar);
  if(which==='verif' && overlayLoopVerif) cancelAnimationFrame(overlayLoopVerif);
  loop();
}
function stopOverlayLoop(which){
  if(which==='daftar'&&overlayLoopDaftar){ cancelAnimationFrame(overlayLoopDaftar); overlayLoopDaftar=null; }
  if(which==='verif'&&overlayLoopVerif){ cancelAnimationFrame(overlayLoopVerif); overlayLoopVerif=null; }
  setOverlayVisible(which,false);
  setChipText(which,false);
}

// ===== Camera toggle =====
function getActiveWhich(){
  const pd=qs('#page-daftar'), pv=qs('#page-verif');
  if(pd&&pd.classList.contains('active')) return 'daftar';
  if(pv&&pv.classList.contains('active')) return 'verif';
  if(pv&&pv.offsetParent!==null) return 'verif';
  return 'daftar';
}
function ensureUnifiedToggle(){ placeUnifiedToggle(); }
function placeUnifiedToggle(){
  const which=getActiveWhich();
  const container=qs(which==='daftar'?'#page-daftar .webcam-controls':'#page-verif .webcam-controls');
  if(!container) return;
  let btn=qs('#toggle-camera');
  if(!btn){
    btn=document.createElement('button');
    btn.id='toggle-camera';
    btn.className='cam-toggle on';
    btn.innerHTML='<i class="fas fa-video"></i> ON';
    btn.addEventListener('click', unifiedToggleHandler);
    container.appendChild(btn);
  }else if(btn.parentElement!==container){
    container.appendChild(btn);
  }
  updateUnifiedToggleUI();
}
function unifiedToggleHandler(){
  const which=getActiveWhich();
  const on=(which==='daftar')?!!streamDaftar:!!streamVerif;
  if(on){
    if(which==='daftar'){ stopStream(streamDaftar); streamDaftar=null; stopOverlayLoop('daftar'); }
    else { stopStream(streamVerif); streamVerif=null; stopOverlayLoop('verif'); }
  }else{
    startStream(which);
  }
  updateUnifiedToggleUI();
  updateButtons();
}
function updateUnifiedToggleUI(){
  const which=getActiveWhich();
  const btn=qs('#toggle-camera'); if(!btn) return;
  const on=(which==='daftar')?!!streamDaftar:!!streamVerif;
  if(on){ btn.classList.remove('on'); btn.classList.add('off'); btn.innerHTML='<i class="fas fa-video-slash"></i> OFF'; }
  else { btn.classList.remove('off'); btn.classList.add('on'); btn.innerHTML='<i class="fas fa-video"></i> ON'; }
}
function stopStream(stream){ if(stream){ stream.getTracks().forEach(t=>t.stop()); } }

// Start stream (no detection)
async function startStream(which){
  try{
    const stream=await navigator.mediaDevices.getUserMedia({ video:{ facingMode:"user", width:{ideal:1280}, height:{ideal:720} }, audio:false });
    if(which==='daftar'){
      stopStream(streamDaftar); streamDaftar=stream;
      const v=qs('#video-daftar'); if(v){ v.srcObject=streamDaftar; v.play?.().catch(()=>{}); v.onloadedmetadata=()=>startOverlayLoop('daftar'); }
    }else{
      stopStream(streamVerif); streamVerif=stream;
      const v=qs('#video-verif'); if(v){ v.srcObject=streamVerif; v.play?.().catch(()=>{}); v.onloadedmetadata=()=>startOverlayLoop('verif'); }
    }
  }catch(e){
    console.error(e);
    showPopup('Gagal akses kamera. Izinkan di browser & tutup aplikasi lain.', { title:'Kamera Error' });
  }finally{
    updateUnifiedToggleUI();
    updateButtons();
  }
}

// ===== Capture + XHR =====
function drawToCanvas(video,canvas){
  const r=video.getBoundingClientRect();
  const w=Math.max(1,Math.round(r.width));
  const h=Math.max(1,Math.round(r.height));
  canvas.width=w; canvas.height=h;
  const ctx=canvas.getContext('2d');
  ctx.save(); ctx.translate(w,0); ctx.scale(-1,1); ctx.drawImage(video,0,0,w,h); ctx.restore();
  return canvas;
}
function canvasToBlob(canvas,mime='image/jpeg',quality=0.9){
  return new Promise((res,rej)=>canvas.toBlob(b=>b?res(b):rej(new Error('toBlob gagal')),mime,quality));
}
async function captureFrames(video,canvas,total=5,interval=150,onProgress){
  const files=[];
  for(let i=1;i<=total;i++){
    const c=drawToCanvas(video,canvas);
    const blob=await canvasToBlob(c,'image/jpeg',0.9);
    files.push(blob);
    if(onProgress) onProgress(i,total);
    if(i<total) await new Promise(r=>setTimeout(r,interval));
  }
  return files;
}
function xhrPost(url,formData,{ onUploadProgress }={}){
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST',url,true);
    xhr.onload=()=>{ try{ resolve({ status:xhr.status, data: JSON.parse(xhr.responseText||'{}') }); }catch(e){ reject(new Error('Respon bukan JSON')); } };
    xhr.onerror=()=>reject(new Error('Network error'));
    if(xhr.upload && typeof onUploadProgress==='function'){
      xhr.upload.onprogress=(e)=>{ if(e.lengthComputable){ onUploadProgress(Math.round(e.loaded/e.total*100)); } };
    }
    xhr.send(formData);
  });
}

// ===== Buttons enabling (tanpa deteksi) =====
function formFilledDaftar(){
  const nik=qs('#nik')?.value.trim();
  const nama=qs('#nama')?.value.trim();
  const ttl=qs('#ttl')?.value.trim();
  const alamat=qs('#alamat')?.value.trim();
  return !!(nik && nama && ttl && alamat);
}
function updateButtons(){
  // Daftar: aktif kalau cam ON + semua field terisi
  const regBtn=qs('#btn-register-capture');
  if(regBtn){
    const on=!!streamDaftar;
    const filled=formFilledDaftar();
    const enable=on && filled;
    regBtn.disabled=!enable;
    regBtn.classList.toggle('btn-disabled', !enable);
  }
  // Verif: aktif kalau cam ON
  const scanBtn=qs('#btn-scan');
  if(scanBtn){
    const enable=!!streamVerif;
    scanBtn.disabled=!enable;
    scanBtn.classList.toggle('btn-disabled', !enable);
  }
}

// ===== Nav + actions =====
function resetRegisterUI(){ ['#nik','#nama','#ttl','#alamat'].forEach(sel=>{ const el=qs(sel); if(el) el.value=''; }); }
function setNavActive(key){ qsa('nav ul li a').forEach(a=>a.classList.remove('active')); const nv=qs('#nav-'+key); if(nv) nv.classList.add('active'); }
function go(pageKey){
  qsa('.page').forEach(p=>p.classList.remove('active'));
  const el=qs('#page-'+pageKey); if(el) el.classList.add('active');
  setNavActive(pageKey);
  if(pageKey==='daftar') resetRegisterUI();
  placeUnifiedToggle(); updateUnifiedToggleUI();

  if(pageKey==='daftar'){ stopStream(streamVerif); streamVerif=null; stopOverlayLoop('verif'); }
  else if(pageKey==='verif'){ stopStream(streamDaftar); streamDaftar=null; stopOverlayLoop('daftar'); }
  else {
    stopStream(streamDaftar); stopStream(streamVerif);
    streamDaftar=null; streamVerif=null;
    stopOverlayLoop('daftar'); stopOverlayLoop('verif');
  }
  updateButtons();
}

// Register click
function bindRegisterButton(){
  const btn=qs('#btn-register-capture'); if(!btn) return;
  btn.addEventListener('click', async ()=>{
    const nik=qs('#nik')?.value.trim();
    const nama=qs('#nama')?.value.trim();
    const ttl=qs('#ttl')?.value.trim();
    const alamat=qs('#alamat')?.value.trim();
    const video=qs('#video-daftar');
    const canvas=document.getElementById('canvas-daftar') || (()=>{ const c=document.createElement('canvas'); c.id='canvas-daftar'; c.style.display='none'; document.body.appendChild(c); return c; })();

    if(!nik||!nama||!ttl||!alamat) return showPopup('Semua field wajib diisi.', { title:'Validasi Error' });
    if(!/^\d+$/.test(nik)) return showPopup('NIK harus angka.', { title:'Validasi Error' });
    if(!/^\d{2}-\d{2}-\d{4}$/.test(ttl)) return showPopup('Format Tanggal lahir salah (DD-MM-YYYY).', { title:'Validasi Error' });
    if(!streamDaftar) return showPopup('Kamera belum ON.', { title:'Kamera Error' });

    btn.disabled=true;
    showBusy('Mengambil gambar...', 'Jangan bergerak', 0);
    try{
      let last=0;
      const frames=await captureFrames(video,canvas,20,150,(i,t)=>{ const p=Math.round(i/t*60); if(p!==last){ setBusyPct(p); last=p; }});
      const fd=new FormData();
      fd.append('nik',nik); fd.append('nama',nama); fd.append('ttl',ttl); fd.append('alamat',alamat);
      frames.forEach((b,i)=>fd.append('files[]',b,`reg_${i}.jpg`));
      setBusyText('Upload & Training...'); setBusyPct(60);
      const { status, data } = await xhrPost('/api/register', fd, {
        onUploadProgress:(pct)=>setBusyPct(60+Math.round(pct*0.35))
      });
      setBusyPct(100); hideBusy();
      if(status===200 && data && data.ok){
        showPopup(data.msg || 'Registrasi berhasil.', { title:'Registrasi Sukses', onOk:()=>go('verif') });
      }else{
        showPopup((data&&data.msg)||'Registrasi gagal.', { title:'Registrasi Gagal' });
      }
    }catch(err){
      console.error(err); hideBusy(); showPopup('Error: '+err.message, { title:'Registrasi Error' });
    }finally{
      btn.disabled=false; updateButtons();
    }
  });
}

// Scan
function ensureScanButton(){
  let btn=qs('#btn-scan');
  const controls=qs('#page-verif .webcam-controls');
  if(!controls) return;
  if(!btn){
    btn=document.createElement('button');
    btn.id='btn-scan';
    btn.className='btn-control';
    btn.innerHTML='<i class="fas fa-search"></i> Scan';
    btn.style.background='#007BFF'; btn.style.color='#fff';
    controls.appendChild(btn);
  }
  btn.onclick=doScan;
}
async function doScan(){
  const video=qs('#video-verif');
  const canvas=document.getElementById('canvas-verif') || (()=>{ const c=document.createElement('canvas'); c.id='canvas-verif'; c.style.display='none'; document.body.appendChild(c); return c; })();
  const detailBtn=qs('#btn-show-detail'); if(detailBtn) detailBtn.style.display='none';
  if(!streamVerif) return showPopup('Kamera belum ON.', { title:'Kamera Error' });

  showBusy('Memindai...', 'Jangan bergerak', 0);
  try{
    let last=0;
    const frames=await captureFrames(video, canvas, 5, 150,(i,t)=>{ const p=Math.round(i/t*70); if(p!==last){ setBusyPct(p); last=p; }});
    const fd=new FormData();
    frames.forEach((b,i)=>fd.append('files[]', b, `scan_${i}.jpg`));
    setBusyText('Memproses...'); setBusyPct(70);
    const { status, data } = await xhrPost('/api/recognize', fd, {
      onUploadProgress:(pct)=>setBusyPct(70+Math.round(pct*0.25))
    });
    setBusyPct(100); hideBusy();
    if(!(status===200&&data)) return showPopup('Respon server invalid.', { title:'Recognize Error' });
    if(!data.ok) return showPopup(data.msg || 'Gagal.', { title:'Recognize Error' });

    const nameEl=qs('#verif-name'); const percent=qs('#verif-percent');
    if(!data.found){
      if(nameEl) nameEl.textContent='Tidak Dikenali';
      if(percent) percent.textContent='(--%)';
      return showPopup(data.msg || 'Tidak dikenali.', { title:'Recognize' });
    }
    if(nameEl) nameEl.textContent=data.name;
    if(percent) percent.textContent=`(${data.confidence}%)`;
    if(detailBtn){
      detailBtn.style.display='inline-block';
      detailBtn.dataset.detail=JSON.stringify(data);
      detailBtn.onclick=()=>showDetailModal(data);
    }
  }catch(err){
    console.error(err); hideBusy(); showPopup('Error scan: '+err.message, { title:'Recognize Error' });
  }
}
function showDetailModal(d){
  const msg=`
NIK:\t${d.nik||'N/A'}
Nama:\t${d.name||'N/A'}
Tgl Lahir:\t${d.dob||'N/A'} (${d.age||'N/A'})
Alamat:\t${d.address||'N/A'}
Confidence:\t${d.confidence||'N/A'}%
  `;
  showPopup(msg,{ title:'Detail Pasien', okText:'Tutup' });
}

// ===== Init =====
document.addEventListener('DOMContentLoaded', ()=>{
  // Navigasi
  qsa('nav [data-link], [data-goto]').forEach(a=>{
    a.addEventListener('click', (e)=>{
      e.preventDefault();
      const key=a.getAttribute('data-link')||a.getAttribute('data-goto');
      if(key) go(key);
    });
  });

  ensureOverlay('daftar'); setOverlayVisible('daftar', false); setChipText('daftar', false);
  ensureOverlay('verif');  setOverlayVisible('verif',  false); setChipText('verif',  false);

  ensureUnifiedToggle();
  bindRegisterButton();
  ensureScanButton();

  // Enable/disable tombol saat user isi form
  ['#nik','#nama','#ttl','#alamat'].forEach(sel=>{
    const el=qs(sel); if(el) el.addEventListener('input', updateButtons);
  });

  updateButtons();
});