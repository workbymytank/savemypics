(() => {
  const C = window.APP_CONFIG || {};
  const $ = s => document.querySelector(s);
  const MAX_PAR = 2, MAX_SIDE = 2000, QUALITY = 0.85;

  const slug = ((new URLSearchParams(location.search).get('e')) || C.DEFAULT_EVENT || 'main')
    .toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'main';

  const store = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  const el = {
    finder: $('#finder'), video: $('#video'), off: $('#off'), offTitle: $('#offTitle'), offBody: $('#offBody'),
    hint: $('#hint'), flash: $('#flash'), shutter: $('#shutter'), flip: $('#flip'),
    gal: $('#gal'), galLabel: $('#galLabel'), nativeCam: $('#nativeCam'),
    tray: $('#tray'), send: $('#send'), sendline: $('#sendline'),
    count: $('#count'), eventName: $('#eventName'), who: $('#who'),
    sheet: $('#sheet'), nameInput: $('#nameInput'), passInput: $('#passInput'),
    passRow: $('#passRow'), passErr: $('#passErr'),
    albumBtn: $('#albumBtn'), album: $('#album'), albumClose: $('#albumClose'),
    tabAll: $('#tabAll'), tabMine: $('#tabMine'), grid: $('#grid'),
    albumEmpty: $('#albumEmpty'), albumMore: $('#albumMore'), albumErr: $('#albumErr'),
    viewer: $('#viewer'), viewImg: $('#viewImg'), viewCap: $('#viewCap'), viewErr: $('#viewErr'),
    viewActions: $('#viewActions'), viewClose: $('#viewClose'), delBtn: $('#delBtn'),
    delConfirm: $('#delConfirm'), delNo: $('#delNo'), delYes: $('#delYes'), delNote: $('#delNote')
  };

  let facing = 'environment', stream = null, needPass = false, closed = false;
  let count = null;
  const items = [];
  let active = 0;

  /* ---------- ชื่อผู้ถ่าย / รหัส ---------- */
  function paintWho() { el.who.textContent = store.get('who') || 'ไม่ระบุชื่อ'; }
  paintWho();
  el.eventName.textContent = C.EVENT_NAME || 'ภาพถ่ายประจำวัน';

  function openSheet(wrongPass) {
    el.nameInput.value = store.get('who');
    el.passInput.value = '';
    el.passRow.hidden = !needPass;
    el.passErr.hidden = !wrongPass;
    if (!el.sheet.open) el.sheet.showModal();
  }
  $('#whoBtn').onclick = () => openSheet(false);
  $('#sheetForm').addEventListener('submit', () => {
    store.set('who', el.nameInput.value.trim());
    if (needPass && el.passInput.value) store.set('pass', el.passInput.value);
    paintWho();
  });

  /* ---------- Apps Script (ไดรฟ์) ---------- */
  const gasReady = () => C.GAS_URL && !/PASTE_DEPLOYMENT_ID/.test(C.GAS_URL);

  async function loadGasConfig() {
    if (!gasReady()) return;
    try {
      const r = await fetch(C.GAS_URL + '?action=config');
      const j = await r.json();
      if (j.ok) {
        needPass = !!j.needPasscode;
        if (needPass && !store.get('pass')) openSheet(false);
      }
    } catch (e) { /* ใช้งานต่อได้ รหัสจะถูกตรวจตอนอัปโหลด */ }
  }

  async function uploadToDrive(it) {
    if (!gasReady()) throw coded('ผู้ดูแลยังไม่ได้ตั้งค่าลิงก์ไดรฟ์', 'NO_CONFIG');
    let r;
    try {
      r = await fetch(C.GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'upload', slug,
          uploader: store.get('who'), passcode: store.get('pass'),
          data: it.b64, owner: ownerToken(), folderId: it.folder
        })
      });
    } catch (e) { throw coded('ส่งไม่ได้ ตรวจสัญญาณอินเทอร์เน็ต', 'NETWORK'); }
    let j;
    try { j = await r.json(); } catch (e) { throw coded('เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง', 'BAD_RESPONSE'); }
    if (!j.ok) throw coded(j.error || 'อัปโหลดไม่สำเร็จ', j.code);
    return j;
  }
  function coded(msg, code) { const e = new Error(msg); e.code = code; return e; }

  /* ---------- Supabase (ชื่องาน, ตัวนับ) ---------- */
  const sbReady = () => C.SUPABASE_URL && C.SUPABASE_ANON_KEY;
  async function sb(path, opts) {
    const r = await fetch(C.SUPABASE_URL + '/rest/v1/' + path, Object.assign({}, opts, {
      headers: {
        apikey: C.SUPABASE_ANON_KEY,
        Authorization: 'Bearer ' + C.SUPABASE_ANON_KEY,
        'Content-Type': 'application/json'
      }
    }));
    if (!r.ok) throw new Error('supabase ' + r.status);
    return r.json();
  }
  async function loadEvent() {
    if (!sbReady()) return;
    try {
      const rows = await sb('events?slug=eq.' + slug + '&select=name,active');
      if (rows[0]) {
        el.eventName.textContent = rows[0].name;
        document.title = rows[0].name;
      } else if (slug !== (C.DEFAULT_EVENT || 'main')) {
        closeEvent('ไม่พบงานนี้', 'ตรวจลิงก์ที่ได้รับจากผู้จัดอีกครั้ง');
      }
    } catch (e) {}
  }
  async function loadCount() {
    if (!sbReady()) { el.albumBtn.hidden = true; return; }
    try {
      count = await sb('rpc/event_photo_count', { method: 'POST', body: JSON.stringify({ p_slug: slug }) });
      paintCount();
    } catch (e) {}
  }
  function paintCount() { if (count !== null) el.count.textContent = count.toLocaleString('th-TH'); }

  function closeEvent(title, body) {
    closed = true;
    stopCamera();
    el.finder.dataset.state = 'off';
    el.offTitle.textContent = title;
    el.offBody.textContent = body;
    el.off.hidden = false;
    $('#retryCam').hidden = true;
    el.hint.hidden = true;
    el.shutter.disabled = true;
    el.flip.setAttribute('aria-disabled', 'true');
    el.galLabel.setAttribute('aria-disabled', 'true');
  }

  /* ---------- กล้อง ---------- */
  function showOff(title, body) {
    el.finder.dataset.state = 'off';
    el.offTitle.textContent = title;
    el.offBody.textContent = body;
    el.off.hidden = false;
    $('#retryCam').hidden = false;
    el.hint.hidden = true;
  }
  function stopCamera() {
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    el.video.srcObject = null;
  }
  async function startCamera() {
    if (closed) return;
    stopCamera();
    el.off.hidden = true;
    el.hint.hidden = false;
    el.finder.dataset.state = 'starting';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return showOff('ยังเปิดกล้องในหน้านี้ไม่ได้', 'กดปุ่มชัตเตอร์เพื่อถ่ายด้วยกล้องของเครื่อง หรือเลือกภาพจากอัลบั้ม');
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1920 } }, audio: false
      });
      el.video.srcObject = stream;
      await el.video.play().catch(() => {});
      el.finder.dataset.state = 'live';
      el.finder.classList.toggle('mirror', facing === 'user');
    } catch (e) {
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      showOff(denied ? 'ยังไม่ได้อนุญาตให้ใช้กล้อง' : 'ยังเปิดกล้องในหน้านี้ไม่ได้',
        denied ? 'อนุญาตกล้องในเบราว์เซอร์แล้วกดลองอีกครั้ง หรือกดชัตเตอร์เพื่อถ่ายด้วยกล้องของเครื่อง'
               : 'กดปุ่มชัตเตอร์เพื่อถ่ายด้วยกล้องของเครื่อง หรือเลือกภาพจากอัลบั้ม');
    }
  }
  $('#retryCam').onclick = startCamera;
  el.flip.onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; startCamera(); };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopCamera(); else if (!el.sheet.open && el.album.hidden) startCamera();
  });

  /* ---------- ถ่าย / เลือกภาพ ---------- */
  function encode(src, sw, sh) {
    const s = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const w = Math.round(sw * s), h = Math.round(sh * s);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(src, 0, 0, w, h);
    const t = document.createElement('canvas');
    const ts = Math.min(1, 160 / Math.max(w, h));
    t.width = Math.round(w * ts); t.height = Math.round(h * ts);
    t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
    const v = document.createElement('canvas');
    const vs = Math.min(1, 900 / Math.max(w, h));
    v.width = Math.round(w * vs); v.height = Math.round(h * vs);
    v.getContext('2d').drawImage(c, 0, 0, v.width, v.height);
    return {
      b64: c.toDataURL('image/jpeg', QUALITY).split(',')[1],
      thumb: t.toDataURL('image/jpeg', 0.7),
      preview: v.toDataURL('image/jpeg', 0.75)
    };
  }
  function fileToImage(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file), i = new Image();
      i.onload = () => { URL.revokeObjectURL(u); res(i); };
      i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('เปิดไฟล์ภาพไม่ได้')); };
      i.src = u;
    });
  }

  el.shutter.onclick = () => {
    if (closed) return;
    if (el.finder.dataset.state === 'live' && el.video.videoWidth) {
      el.flash.classList.remove('on'); void el.flash.offsetWidth; el.flash.classList.add('on');
      if (navigator.vibrate) navigator.vibrate(15);
      addShot(encode(el.video, el.video.videoWidth, el.video.videoHeight));
    } else {
      el.nativeCam.click();
    }
  };

  async function handleFiles(files) {
    for (const f of Array.from(files)) {
      if (!/^image\//.test(f.type) && !/\.(heic|heif)$/i.test(f.name)) continue;
      try {
        const img = await fileToImage(f);
        addShot(encode(img, img.naturalWidth, img.naturalHeight));
      } catch (e) {
        addShot(null, e.message);
      }
    }
  }
  [el.gal, el.nativeCam].forEach(inp => inp.addEventListener('change', e => {
    handleFiles(e.target.files);
    e.target.value = '';
  }));

  /* ---------- คิวอัปโหลด ---------- */
  function addShot(enc, failMsg) {
    const it = { folder: store.get('folder'), b64: enc && enc.b64, thumb: enc && enc.thumb, preview: enc && enc.preview, state: failMsg ? 'err' : 'wait', msg: failMsg || '', tries: 0 };
    it.node = document.createElement('button');
    it.node.type = 'button';
    it.node.className = 'shot';
    it.node.innerHTML = '<img alt=""><span class="tag"></span>';
    if (it.thumb) it.node.querySelector('img').src = it.thumb;
    it.node.onclick = () => {
      if (it.state === 'err' && it.b64) { it.state = 'wait'; it.tries = 0; pump(); }
      else if (it.state === 'ok' && it.fileId) {
        openViewer({ drive_file_id: it.fileId, uploader: store.get('who'), created_at: new Date().toISOString(), mine: true },
          it.node, it.preview, it);
      }
    };
    el.tray.prepend(it.node);
    items.push(it);
    pump();
  }

  function paint(it) {
    it.node.dataset.s = it.state;
    const tag = it.node.querySelector('.tag');
    const labels = { wait: '', up: '', ok: '', err: it.b64 ? 'ลองใหม่' : 'ข้าม' };
    tag.textContent = labels[it.state];
    tag.hidden = !labels[it.state];
    it.node.setAttribute('aria-label',
      { wait: 'รอส่ง', up: 'กำลังส่งเข้าไดรฟ์', ok: 'ส่งเข้าไดรฟ์แล้ว', err: it.msg + ' แตะเพื่อลองใหม่' }[it.state]);
  }
  function paintSummary() {
    el.send.hidden = items.length === 0;
    const ok = items.filter(x => x.state === 'ok').length;
    const bad = items.filter(x => x.state === 'err').length;
    el.sendline.textContent = 'ส่งเข้าไดรฟ์แล้ว ' + ok + ' จาก ' + items.length + ' ภาพ' +
      (bad ? ' · ' + bad + ' ภาพส่งไม่สำเร็จ แตะที่ภาพเพื่อลองใหม่' : '');
  }

  function pump() {
    items.forEach(paint);
    paintSummary();
    while (active < MAX_PAR) {
      const next = items.find(x => x.state === 'wait');
      if (!next) break;
      send(next);
    }
  }

  async function send(it) {
    active++;
    it.state = 'up'; paint(it);
    try {
      const res = await uploadToDrive(it);
      it.fileId = res.fileId;
      it.state = 'ok';
      it.b64 = null;
      if (count !== null) { count++; paintCount(); }
    } catch (e) {
      it.msg = e.message;
      if (e.code === 'BAD_PASSCODE') {
        store.set('pass', '');
        it.state = 'err';
        openSheet(true);
      } else if (e.code === 'NETWORK' && it.tries < 1) {
        it.tries++;
        it.state = 'wait';
        setTimeout(pump, 2500);
      } else {
        it.state = 'err';
      }
    }
    active--;
    pump();
  }

  /* ---------- อัลบั้มกลาง ---------- */
  function ownerToken() {
    let t = store.get('owner');
    if (!t) {
      t = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now())
        .replace(/-/g, '');
      store.set('owner', t);
    }
    return t;
  }
  const thumbUrl = (id, w) => 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(id) + '&sz=w' + w;
  const PAGE = 48;
  const album = { tab: 'all', rows: [], done: false, loading: false, gen: 0, current: null };

  function openAlbum() {
    if (!sbReady()) return;
    el.album.hidden = false;
    document.body.style.overflow = 'hidden';
    stopCamera();
    setTab(album.tab);
  }
  function closeAlbum() {
    el.album.hidden = true;
    document.body.style.overflow = '';
    startCamera();
    loadCount();
  }
  function setTab(t) {
    album.tab = t;
    album.gen++;
    album.rows = [];
    album.done = false;
    album.loading = false;
    el.grid.textContent = '';
    el.albumErr.hidden = true;
    el.tabAll.setAttribute('aria-selected', String(t === 'all'));
    el.tabMine.setAttribute('aria-selected', String(t === 'mine'));
    loadMore();
  }
  async function loadMore() {
    if (album.loading || album.done) return;
    const gen = album.gen;
    album.loading = true;
    el.albumErr.hidden = true;
    paintAlbumFooter();
    try {
      const last = album.rows[album.rows.length - 1];
      const rows = await sb('rpc/list_photos', {
        method: 'POST',
        body: JSON.stringify({
          p_slug: slug, p_limit: PAGE, p_before: last ? last.created_at : null,
          p_token: ownerToken(), p_mine: album.tab === 'mine'
        })
      });
      if (gen !== album.gen) return;
      rows.forEach(r => { album.rows.push(r); el.grid.appendChild(cell(r)); });
      album.done = rows.length < PAGE;
    } catch (e) {
      if (gen !== album.gen) return;
      el.albumErr.hidden = false;
    }
    album.loading = false;
    paintAlbumFooter();
  }
  function paintAlbumFooter() {
    const n = album.rows.length;
    const failed = !el.albumErr.hidden;
    el.albumEmpty.hidden = !(n === 0 && !album.loading && !failed && album.done);
    el.albumEmpty.textContent = album.tab === 'mine'
      ? 'ยังไม่มีภาพที่ส่งจากเครื่องนี้ ถ่ายภาพแรกได้เลย (ของฉัน คือภาพที่ส่งจากเบราว์เซอร์นี้)'
      : 'ยังไม่มีภาพในอัลบั้ม ถ่ายภาพแรกของงานได้เลย';
    el.albumMore.hidden = !(album.loading || failed || !album.done);
    el.albumMore.disabled = album.loading;
    el.albumMore.textContent = album.loading ? 'กำลังโหลด…' : (failed ? 'ลองใหม่' : 'โหลดเพิ่ม');
  }
  function cell(r) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cell';
    b.dataset.mine = String(!!r.mine);
    b.setAttribute('aria-label', 'ดูภาพของ ' + (r.uploader || 'ไม่ระบุชื่อ'));
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = '';
    img.src = thumbUrl(r.drive_file_id, 400);
    img.onerror = () => { img.remove(); b.classList.add('broken'); };
    b.appendChild(img);
    b.onclick = () => openViewer(r, b);
    return b;
  }
  function openViewer(r, node, preview, item) {
    album.current = { r, node, item };
    el.viewImg.src = preview || thumbUrl(r.drive_file_id, 1600);
    const when = new Date(r.created_at).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
    el.viewCap.textContent = 'ถ่ายโดย ' + (r.uploader || 'ไม่ระบุชื่อ') + ' · ' + when + (r.mine ? ' · ภาพของคุณ' : '');
    el.viewErr.hidden = true;
    el.viewActions.hidden = false;
    el.delConfirm.hidden = true;
    el.delNote.hidden = true;
    el.delBtn.hidden = !r.mine;
    el.viewer.showModal();
  }
  async function doDelete() {
    const cur = album.current;
    if (!cur) return;
    el.delYes.disabled = true;
    el.viewErr.hidden = true;
    try {
      if (!gasReady()) throw new Error('ผู้ดูแลยังไม่ได้ตั้งค่าลิงก์ไดรฟ์');
      let r;
      try {
        r = await fetch(C.GAS_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ action: 'delete', fileId: cur.r.drive_file_id, owner: ownerToken() })
        });
      } catch (e) { throw new Error('ส่งคำสั่งไม่ได้ ตรวจสัญญาณอินเทอร์เน็ตแล้วลองใหม่'); }
      let j;
      try { j = await r.json(); } catch (e) { throw new Error('เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง'); }
      if (!j.ok) throw new Error(j.error || 'ลบไม่สำเร็จ');
      cur.node.remove();
      album.rows = album.rows.filter(x => x !== cur.r);
      if (cur.item) { const i = items.indexOf(cur.item); if (i >= 0) items.splice(i, 1); paintSummary(); }
      if (count !== null) { count = Math.max(0, count - 1); paintCount(); }
      el.viewer.close();
      paintAlbumFooter();
    } catch (e) {
      el.viewErr.textContent = e.message || 'ลบไม่สำเร็จ ลองใหม่อีกครั้ง';
      el.viewErr.hidden = false;
      el.delConfirm.hidden = true;
      el.delNote.hidden = true;
      el.viewActions.hidden = false;
    }
    el.delYes.disabled = false;
  }
  el.albumBtn.onclick = openAlbum;
  el.albumClose.onclick = closeAlbum;
  el.tabAll.onclick = () => setTab('all');
  el.tabMine.onclick = () => setTab('mine');
  el.albumMore.onclick = loadMore;
  el.viewClose.onclick = () => el.viewer.close();
  el.viewer.addEventListener('close', () => { el.viewImg.removeAttribute('src'); });
  el.delBtn.onclick = () => { el.viewActions.hidden = true; el.delConfirm.hidden = false; el.delNote.hidden = false; };
  el.delNo.onclick = () => { el.delConfirm.hidden = true; el.delNote.hidden = true; el.viewActions.hidden = false; };
  el.delYes.onclick = doDelete;

  /* ---------- เริ่มทำงาน ---------- */
  loadEvent();
  loadCount();
  setInterval(() => { if (!document.hidden) loadCount(); }, 20000);
  loadGasConfig();
  startCamera();
})();
