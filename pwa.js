// ปุ่ม "ติดตั้งแอป" ลงหน้าจอโฮม
(() => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  const btn = document.getElementById('installBtn');
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!btn || installed) return;
  let prompt = null;
  btn.hidden = false;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; });
  addEventListener('appinstalled', () => { btn.hidden = true; });
  btn.onclick = async () => {
    if (prompt) { const p = prompt; prompt = null; p.prompt(); return; }
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    document.getElementById('installHelp').textContent = ios
      ? 'เปิดหน้านี้ใน Safari กดปุ่มแชร์ แล้วเลือก "เพิ่มไปยังหน้าจอโฮม"'
      : 'เปิดหน้านี้ใน Chrome กดเมนู ⋮ แล้วเลือก "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก"';
    document.getElementById('installSheet').showModal();
  };
})();
