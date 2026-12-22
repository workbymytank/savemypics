// รับภาพจากหน้าเว็บ เก็บลง Google Drive และบันทึกรายการลง Supabase
var DEFAULT_FOLDER_ID = '1BttUSQEs9GSZ7Q1bbfeT0Bsisf_vt0TS';
var MAX_B64 = 8 * 1024 * 1024; // ประมาณ 6 MB ต่อภาพ

function prop_(k) { return (PropertiesService.getScriptProperties().getProperty(k) || '').trim(); }
function folderId_() { return prop_('FOLDER_ID') || DEFAULT_FOLDER_ID; }

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function fail_(msg, code) { var e = new Error(msg); e.code = code; e.isUser = true; return e; }

function doGet() {
  return json_({ ok: true, needPasscode: !!prop_('PASSCODE') });
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    if (body.action === 'upload') return json_(upload_(body));
    if (body.action === 'delete') return json_(remove_(body));
    if (/^(folders|createFolder|renameFolder|deleteFolder)$/.test(body.action)) return json_(folders_(body));
    throw fail_('คำสั่งไม่ถูกต้อง', 'BAD_ACTION');
  } catch (err) {
    console.error(err && err.stack || err);
    return json_({ ok: false, error: err.isUser ? err.message : 'เซิร์ฟเวอร์ขัดข้อง ลองใหม่อีกครั้ง', code: err.code || 'SERVER' });
  }
}

function ownerHash_(token) {
  if (!/^[A-Za-z0-9]{8,64}$/.test(String(token || ''))) throw fail_('ข้อมูลเครื่องไม่ถูกต้อง', 'BAD_OWNER');
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}

function supabase_(path, options) {
  var url = prop_('SUPABASE_URL').replace(/\/+$/, ''), key = prop_('SUPABASE_SERVICE_KEY');
  if (!url || !key) return null;
  var headers = { apikey: key };
  if (key.indexOf('eyJ') === 0) headers.Authorization = 'Bearer ' + key;
  var o = options || {};
  var r = UrlFetchApp.fetch(url + '/rest/v1/' + path, {
    method: o.method || 'get', headers: headers, contentType: 'application/json',
    payload: o.body ? JSON.stringify(o.body) : undefined, muteHttpExceptions: true
  });
  if (r.getResponseCode() >= 300) throw new Error('Supabase ' + r.getResponseCode() + ' ' + r.getContentText());
  var text = r.getContentText();
  return text ? JSON.parse(text) : true;
}

function child_(parent, name) {
  var it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function upload_(b) {
  var pass = prop_('PASSCODE');
  if (pass && b.passcode !== pass) throw fail_('รหัสเข้าร่วมงานไม่ถูกต้อง', 'BAD_PASSCODE');
  var slug = String(b.slug || '');
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) throw fail_('ชื่องานไม่ถูกต้อง', 'BAD_EVENT');
  var owner = ownerHash_(b.owner);
  if (typeof b.data !== 'string' || !b.data || b.data.length > MAX_B64) throw fail_('ขนาดภาพไม่ถูกต้อง', 'BAD_IMAGE');
  if (b.data.indexOf('/9j/') !== 0) throw fail_('รองรับเฉพาะภาพ JPEG', 'BAD_IMAGE');

  var eventName = slug;
  var events = null;
  try { events = supabase_('events?slug=eq.' + slug + '&active=is.true&select=name'); }
  catch (err) { console.error(err); }
  if (events) {
    if (!events.length) throw fail_('ไม่พบงานนี้', 'BAD_EVENT');
    eventName = events[0].name;
  }

  var uploader = String(b.uploader || '').replace(/[\\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 30);
  var now = new Date(), tz = Session.getScriptTimeZone();
  var name = Utilities.formatDate(now, tz, 'HHmmss') + '_' + (uploader || 'guest') + '_' +
    Utilities.getUuid().slice(0, 6) + '.jpg';
  var blob = Utilities.newBlob(Utilities.base64Decode(b.data), 'image/jpeg', name);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  var folder;
  try {
    var root = DriveApp.getFolderById(folderId_());
    var target = b.folderId ? sub_(root, b.folderId) : child_(root, eventName);
    folder = child_(target, Utilities.formatDate(now, tz, 'yyyy-MM-dd'));
  } finally { lock.releaseLock(); }

  var file = folder.createFile(blob);
  file.setDescription(owner); // ใช้ตรวจสิทธิ์ตอนลบ

  var logged = false;
  try {
    logged = !!supabase_('photos', { method: 'post', body: {
      event_slug: slug, drive_file_id: file.getId(), file_name: name, uploader: uploader || null, owner_hash: owner
    } });
  } catch (err) { console.error(err); } // ภาพอยู่ในไดรฟ์แล้ว ไม่ให้การอัปโหลดล้มเพราะฐานข้อมูล
  return { ok: true, fileId: file.getId(), logged: logged };
}

function remove_(b) {
  var owner = ownerHash_(b.owner);
  var id = String(b.fileId || '');
  if (!/^[A-Za-z0-9_-]{10,100}$/.test(id)) throw fail_('ไม่พบภาพ', 'NOT_FOUND');
  var file = DriveApp.getFileById(id);
  if (file.getDescription() !== owner) throw fail_('ลบได้เฉพาะภาพที่ส่งจากเครื่องนี้', 'NOT_OWNER');
  file.setTrashed(true);
  try { supabase_('photos?drive_file_id=eq.' + id, { method: 'delete' }); }
  catch (err) { console.error(err); }
  return { ok: true };
}

// ---------- จัดการโฟลเดอร์ (เฉพาะโฟลเดอร์ย่อยชั้นแรกของโฟลเดอร์กลาง) ----------
function sub_(root, id) {
  var it = root.getFolders();
  while (it.hasNext()) { var f = it.next(); if (f.getId() === id) return f; }
  throw fail_('ไม่พบโฟลเดอร์ที่เลือก กดปุ่ม "โฟลเดอร์" เพื่อเลือกใหม่', 'NO_FOLDER');
}

function checkAdmin_(given) {
  var real = prop_('ADMIN_PASSCODE');
  if (!real) throw fail_('ยังไม่ได้ตั้ง ADMIN_PASSCODE ใน Script Properties', 'NO_ADMIN');
  var cache = CacheService.getScriptCache(), n = Number(cache.get('adminFail') || 0);
  if (n >= 10) throw fail_('ใส่รหัสผิดหลายครั้ง รอ 10 นาที', 'LOCKED');
  if (given !== real) {
    cache.put('adminFail', String(n + 1), 600);
    throw fail_('รหัสผู้ดูแลไม่ถูกต้อง', 'BAD_ADMIN');
  }
}

function hasFiles_(f) {
  if (f.getFiles().hasNext()) return true;
  var it = f.getFolders();
  while (it.hasNext()) if (hasFiles_(it.next())) return true;
  return false;
}

function folders_(b) {
  var pass = prop_('PASSCODE');
  if (pass && b.passcode !== pass) throw fail_('รหัสเข้าร่วมงานไม่ถูกต้อง', 'BAD_PASSCODE');
  var root = DriveApp.getFolderById(folderId_());
  if (b.action !== 'folders') {
    checkAdmin_(b.admin);
    var name = String(b.name || '').replace(/[\\\/\u0000-\u001f]/g, '').trim().slice(0, 60);
    if (b.action !== 'deleteFolder') {
      if (!name) throw fail_('กรุณาใส่ชื่อโฟลเดอร์', 'BAD_NAME');
      if (root.getFoldersByName(name).hasNext()) throw fail_('มีโฟลเดอร์ชื่อนี้แล้ว', 'DUPLICATE');
    }
    if (b.action === 'createFolder') root.createFolder(name);
    else {
      var target = sub_(root, b.folderId);
      if (b.action === 'renameFolder') target.setName(name);
      else {
        if (hasFiles_(target)) throw fail_('โฟลเดอร์ยังมีไฟล์ ลบได้เฉพาะโฟลเดอร์ว่าง', 'NOT_EMPTY');
        target.setTrashed(true);
      }
    }
  }
  var list = [], it = root.getFolders();
  while (it.hasNext()) { var f = it.next(); list.push({ id: f.getId(), name: f.getName() }); }
  list.sort(function (a, c) { return a.name.localeCompare(c.name); });
  return { ok: true, folders: list };
}

// กด Run ฟังก์ชันนี้หนึ่งครั้งเพื่ออนุญาตสิทธิ์และตรวจการตั้งค่า
function testSetup() {
  var folder = DriveApp.getFolderById(folderId_());
  folder.createFile('setup-test.txt', 'ok').setTrashed(true);
  console.log('เขียนลงโฟลเดอร์ได้: ' + folder.getName());
  var rows = supabase_('photos?select=id&limit=1');
  console.log(rows ? 'เชื่อม Supabase ได้' : 'ยังไม่ได้ตั้ง SUPABASE_URL / SUPABASE_SERVICE_KEY (อัลบั้มจะว่าง)');
}
