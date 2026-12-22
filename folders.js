// จัดการโฟลเดอร์ปลายทางใน Google Drive
(() => {
  const C = window.APP_CONFIG, $ = id => document.getElementById(id);
  const get = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const DEF = 'ค่าเริ่มต้น (ภาพถ่ายประจำวัน)';
  let admin = '', busy = false;
  if (C.DRIVE_URL) $('driveLink').href = C.DRIVE_URL;

  const say = t => { $('folderMsg').textContent = t; $('folderMsg').hidden = !t; };
  const pick = (id, name) => { set('folder', id); set('folderName', name); };

  function button(text, cls, fn) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = cls; b.textContent = text; b.onclick = fn;
    return b;
  }
  function paint(list) {
    const cur = list.find(f => f.id === get('folder'));
    if (get('folder') && !cur) pick('', '');
    if (cur) set('folderName', cur.name);
    $('folderCur').textContent = get('folderName') || DEF;
    $('folderList').textContent = '';
    [{ id: '', name: DEF }, ...list].forEach(f => {
      const row = document.createElement('div');
      row.className = 'frow';
      row.append(button((f.id === get('folder') ? '✓ ' : '') + f.name, 'pick', () => { pick(f.id, f.id ? f.name : ''); paint(list); }));
      if (f.id) {
        const a = document.createElement('a');
        a.className = 'link'; a.textContent = 'เปิด'; a.target = '_blank'; a.rel = 'noopener';
        a.href = 'https://drive.google.com/drive/folders/' + encodeURIComponent(f.id);
        row.append(a,
          button('เปลี่ยนชื่อ', 'link', () => {
            const name = prompt('ชื่อใหม่', f.name);
            if (name) call('renameFolder', { folderId: f.id, name });
          }),
          button('ลบ', 'link', () => {
            if (confirm('ลบโฟลเดอร์ "' + f.name + '" ?')) call('deleteFolder', { folderId: f.id });
          }));
      }
      $('folderList').append(row);
    });
  }
  async function call(action, extra) {
    if (busy) return;
    if (action !== 'folders' && !admin) admin = prompt('รหัสผู้ดูแล') || '';
    if (action !== 'folders' && !admin) return;
    busy = true; say('กำลังโหลด…');
    try {
      const r = await fetch(C.GAS_URL, {
        method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(Object.assign({ action, admin, passcode: get('pass') }, extra))
      });
      const j = await r.json();
      if (!j.ok) { if (j.code === 'BAD_ADMIN') admin = ''; say(j.error); }
      else { say(''); paint(j.folders); if (action === 'createFolder') $('folderName').value = ''; }
    } catch (e) { say('เชื่อมต่อ Apps Script ไม่ได้ ตรวจอินเทอร์เน็ตและการ Deploy'); }
    busy = false;
  }
  $('folderBtn').onclick = () => { paint([]  .concat(get('folder') ? [{ id: get('folder'), name: get('folderName') }] : [])); $('folderSheet').showModal(); call('folders'); };
  $('folderAdd').onclick = () => call('createFolder', { name: $('folderName').value });
})();
