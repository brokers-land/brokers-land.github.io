/* ระบบลูกค้าในหน้า admin: รายชื่อ + บันทึกการคุย
   ข้อมูลเก็บใน repository ส่วนตัว (CFG.crmRepo) เท่านั้น ห้ามเก็บใน repo ของเว็บเพราะเป็นสาธารณะ */
(function () {
  'use strict';
  var B = window.BL, esc = B.esc, CFG = window.BL_CONFIG || {};
  var REPO = '/repos/' + encodeURIComponent(CFG.owner) + '/' + encodeURIComponent(CFG.crmRepo);
  var FILE = 'crm.json';
  var STATUS = { talking: 'กำลังคุย', visit: 'นัดดูที่', deal: 'ตกลงซื้อ', lost: 'ไม่ซื้อ' };
  var CHANNEL = ['โทร', 'LINE', 'เจอตัว', 'Facebook', 'อีเมล', 'อื่น ๆ'];

  var ctx = null; // { gh, lands } จาก admin.js
  var st;
  // keep = เก็บสิ่งที่พิมพ์ค้างไว้ (Token หมดอายุ) แต่ล้างข้อมูลลูกค้าที่โหลดมา
  function reset(keep) {
    var old = keep && st ? st : { forms: {}, logs: {}, edits: {} };
    st = { state: 'idle', data: null, sha: null, view: 'list', cid: null, form: null, forms: old.forms, logs: old.logs, edits: old.edits, back: false, editLog: null, busy: false, error: '', q: '', land: '', status: '', day: '', gen: (st ? st.gen : 0) + 1 };
  }
  reset();

  // ---------- เก็บข้อมูล ----------
  function toB64(text) { var s = ''; new TextEncoder().encode(text).forEach(function (c) { s += String.fromCharCode(c); }); return btoa(s); }
  function fromB64(b64) { var bin = atob(b64.replace(/\s/g, '')), a = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new TextDecoder().decode(a); }
  function fail(code) { var e = new Error(code); e.code = code; return e; }

  // ตรวจทุกครั้งก่อนอ่านและเขียนว่า repo เป็น Private จริง
  function checkRepo() {
    return ctx.gh('GET', REPO).then(function (r) { if (r.private !== true) throw fail('public'); },
      function (e) { throw e.status === 404 ? fail('missing') : e; });
  }
  function readFile(file, empty) {
    return checkRepo().then(function () {
      return ctx.gh('GET', REPO + '/contents/' + file).then(function (f) {
        // ไฟล์เกิน 1MB GitHub ไม่ส่งเนื้อหามาด้วย ต้องขอผ่าน blobs
        return f.content ? f : ctx.gh('GET', REPO + '/git/blobs/' + f.sha);
      }).then(function (f) { return { sha: f.sha, data: JSON.parse(fromB64(f.content)) }; },
        function (e) { if (e.status === 404) return { sha: null, data: empty }; throw e; });
    });
  }
  function writeFile(file, data, sha, msg) {
    var body = { message: msg, content: toB64(JSON.stringify(data, null, 1) + '\n') };
    if (sha) body.sha = sha;
    return ctx.gh('PUT', REPO + '/contents/' + file, body).then(function (r) { return r.content.sha; });
  }
  function fetchData() { return readFile(FILE, { nextId: 1, nextLog: 1, customers: [] }); }
  function put(change, msg) {
    var next = JSON.parse(JSON.stringify(st.data));
    change(next);
    if (JSON.stringify(next) === JSON.stringify(st.data)) return Promise.resolve(); // ไม่มีอะไรเปลี่ยน หรือบันทึกเข้าไปแล้วรอบก่อน
    return writeFile(FILE, next, st.sha, msg).then(function (sha) { st.data = next; st.sha = sha; });
  }
  function errText(e) {
    if (e.code === 'clash') return e.text;
    if (e.code === 'gone') return 'ลูกค้าหรือบันทึกนี้ถูกลบไปแล้วจากเครื่องอื่น';
    if (e.code === 'public') return 'ยังไม่ได้บันทึก เพราะ repository ' + CFG.crmRepo + ' เป็นแบบสาธารณะ ต้องเปลี่ยนเป็น Private ก่อน';
    if (e.code === 'missing') return 'ไม่พบ repository ' + CFG.crmRepo + ' หรือ Token ไม่มีสิทธิ์เข้าถึง';
    if (e.status === 401) return 'Token หมดอายุหรือไม่ถูกต้อง กรุณาออกจากระบบแล้วเข้าใหม่';
    if (e.status === 403) return 'Token ไม่มีสิทธิ์เขียนลง ' + CFG.crmRepo + ' (ต้องเปิด Contents: Read and write)';
    return 'เชื่อมต่อ GitHub ไม่สำเร็จ: ' + e.message;
  }
  // change(data) ต้องแก้เฉพาะส่วนของตัวเอง เพราะถ้ามีการบันทึกจากเครื่องอื่นจะโหลดใหม่แล้วทำซ้ำบนข้อมูลล่าสุด
  function save(change, msg, toast, done) {
    if (st.busy) return Promise.resolve();
    var gen = st.gen;
    st.busy = true; st.error = ''; draw();
    return checkRepo().then(function () { return put(change, msg); }).catch(function (e) {
      if (e.status !== 409 && e.status !== 422) throw e;
      return fetchData().then(function (r) { st.data = r.data; st.sha = r.sha; return put(change, msg); });
    }).then(function () {
      if (gen !== st.gen) return;
      st.busy = false; if (done) done(); st.error = sync(); draw(); B.toast(toast);
    }, function (e) {
      if (gen !== st.gen) return;
      st.busy = false; sync();
      st.error = errText(e) + (e.status || e.code ? '' : ' · กดบันทึกอีกครั้งได้เลย ระบบจะไม่บันทึกซ้ำ'); draw();
    });
  }
  function load() {
    var gen = st.gen;
    st.state = 'loading'; st.error = ''; draw();
    return fetchData().then(function (r) {
      if (gen !== st.gen) return;
      st.data = r.data; st.sha = r.sha; st.state = 'ready';
      st.error = sync();
      draw();
    }, function (e) {
      if (gen !== st.gen) return;
      st.state = e.code === 'missing' || e.code === 'public' ? e.code : 'error'; st.error = st.state === 'error' ? errText(e) : ''; draw();
    });
  }

  // ---------- ตัวช่วย ----------
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function find(d, id) { for (var i = 0; i < d.customers.length; i++) if (d.customers[i].id === id) return d.customers[i]; return null; }
  function must(d, id) { var c = find(d, id); if (!c) throw fail('gone'); return c; }
  function byNew(a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id; }
  function lastLog(c) { return c.logs.slice().sort(byNew)[0]; }
  function land(id) { return ctx.lands().filter(function (l) { return l.id === id; })[0]; }
  function landName(id) { var l = land(id); return B.code({ id: id }) + ' ' + (l ? l.title : '(ลบประกาศแล้ว)'); }
  function chip(s) { return '<span class="chip static crm-' + esc(s) + '">' + (STATUS[s] || '') + '</span>'; }
  function val(id) { var e = document.getElementById(id); return e ? e.value.trim() : ''; }
  function opt(v, text, cur) { return '<option value="' + esc(v) + '"' + (String(cur) === String(v) ? ' selected' : '') + '>' + esc(text) + '</option>'; }
  function statusOpts(cur) { return Object.keys(STATUS).map(function (k) { return opt(k, STATUS[k], cur); }).join(''); }
  function active(c) { return c.status === 'talking' || c.status === 'visit'; }
  function due(c) { return active(c) && c.follow && c.follow <= today(); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  function blankLog() { return { uid: uid(), date: today(), ch: CHANNEL[0], text: '' }; }
  function logDraft() { var k = st.cid || 'new'; return st.logs[k] || (st.logs[k] = blankLog()); }
  function toForm(c) { return { name: c.name, phone: c.phone, line: c.line, status: c.status, follow: c.follow, note: c.note, lands: c.lands.slice() }; }

  // ---------- ร่างที่ยังไม่บันทึก ----------
  // st.forms[รหัสลูกค้า หรือ 'new'] = { f: ค่าที่พิมพ์, base: ค่าตอนเปิด, uid: รหัสกันบันทึกซ้ำของลูกค้าใหม่ }
  var LABEL = { name: 'ชื่อ', phone: 'เบอร์โทร', line: 'LINE', status: 'สถานะ', follow: 'วันนัดติดตาม', note: 'หมายเหตุ', lands: 'แปลงที่สนใจ' };
  function norm(k, v) { return k === 'lands' ? v.slice().sort().join() : String(v == null ? '' : v).replace(/\r\n/g, '\n').trim(); }
  function same(k, a, b) { return norm(k, a) === norm(k, b); }
  function changed(h) { return Object.keys(LABEL).filter(function (k) { return !same(k, h.f[k], h.base[k]); }); }
  function clashes(h, c) { return changed(h).filter(function (k) { return !same(k, c[k], h.base[k]) && !same(k, c[k], h.f[k]); }); }
  function clashText(c, keys) {
    return 'ข้อมูลของ ' + c.name + ' ถูกแก้จากเครื่องอื่น: ' + keys.map(function (k) {
      var v = k === 'status' ? STATUS[c[k]] : k === 'lands' ? c[k].map(landName).join(', ') : k === 'follow' && c[k] ? B.fmtDate(c[k]) : c[k];
      return LABEL[k] + ' เป็น "' + (v || 'ว่าง') + '"';
    }).join(', ') + ' · ถ้าบันทึกอีกครั้ง ค่าที่คุณพิมพ์จะทับ';
  }
  function byUid(list, id) { return id ? list.filter(function (x) { return x.uid === id; })[0] : null; }
  function hasText(g) { return !!(g && g.text.trim()); }
  function openForm(key, fresh) {
    var h = st.forms[key];
    st.back = !!(h && changed(h).length) || (key === 'new' && hasText(st.logs['new']));
    if (!st.back) { h = st.forms[key] = { f: fresh, base: JSON.parse(JSON.stringify(fresh)), uid: uid() }; if (key === 'new') delete st.logs['new']; }
    st.form = h.f;
  }
  // หลังได้ข้อมูลชุดใหม่: ช่องที่ไม่ได้แก้ใช้ค่าล่าสุด ช่องที่แก้ไว้คงเดิม คืนข้อความเตือนถ้าแก้ชนกัน
  function sync() {
    var warn = [];
    var n = st.forms['new'], made = n && byUid(st.data.customers, n.uid);
    if (made) { // บันทึกเข้าไปแล้วตั้งแต่รอบที่เน็ตหลุด
      delete st.forms['new']; delete st.logs['new'];
      if (st.view === 'new') { open(made.id); B.toast('ลูกค้าคนนี้บันทึกไว้แล้ว'); }
    }
    Object.keys(st.forms).forEach(function (key) {
      if (key === 'new') return;
      var h = st.forms[key], c = find(st.data, Number(key));
      if (!c) { delete st.forms[key]; return; }
      var bad = clashes(h, c); if (bad.length) warn.push(clashText(c, bad));
      var mine = changed(h), latest = toForm(c);
      Object.keys(LABEL).forEach(function (k) { if (mine.indexOf(k) < 0) h.f[k] = latest[k]; });
      h.base = toForm(c);
    });
    Object.keys(st.logs).forEach(function (key) {
      if (key === 'new') return;
      var c = find(st.data, Number(key)); if (!c || byUid(c.logs, st.logs[key].uid)) delete st.logs[key];
    });
    Object.keys(st.edits).forEach(function (key) {
      var c = find(st.data, Number(key)); if (!c || !c.logs.some(function (l) { return l.id === st.edits[key].id; })) delete st.edits[key];
    });
    if (st.cid) { if (find(st.data, st.cid)) st.editLog = st.edits[st.cid] || null; else { st.view = 'list'; st.cid = null; st.editLog = null; } }
    return warn.join(' / ');
  }
  function isDirty() {
    return Object.keys(st.forms).some(function (k) { return changed(st.forms[k]).length; }) || Object.keys(st.logs).some(function (k) { return hasText(st.logs[k]); }) ||
      Object.keys(st.edits).some(function (k) {
        var c = st.data && find(st.data, Number(k)), e = st.edits[k], l = c && c.logs.filter(function (x) { return x.id === e.id; })[0];
        return !l || l.text !== e.text || l.date !== e.date || l.ch !== e.ch;
      });
  }

  // ---------- หน้าจอ ----------
  function draw() {
    if (ctx.changed) ctx.changed();
    var el = document.getElementById('crm'); if (!el) return;
    var err = st.error ? '<div class="note err" role="alert">' + esc(st.error) + '</div>' : '';
    if (st.state === 'idle' || st.state === 'loading') { el.innerHTML = B.skTable(5); return; }
    if (st.state === 'missing' || st.state === 'public') { el.innerHTML = setup(); return; }
    if (st.state === 'error') { el.innerHTML = err + '<button class="btn" data-crm="reload">ลองอีกครั้ง</button>'; return; }
    el.innerHTML = err + (st.view === 'detail' || st.view === 'new' ? detail() : st.view === 'day' ? dayView() : list());
    if (st.view === 'list') drawRows();
    if (st.view === 'day') drawDays();
  }

  function setup() {
    var owner = encodeURIComponent(CFG.owner), repo = esc(CFG.crmRepo);
    if (st.state === 'public') return '<div class="panel form crm-setup"><h2>ต้องเปลี่ยน ' + repo + ' เป็น Private ก่อน</h2>' +
      '<p>ตอนนี้ repository นี้เป็นสาธารณะ ใครก็เปิดดูข้อมูลลูกค้าได้ ระบบจึงไม่อ่านและไม่บันทึกอะไรลงไป</p>' +
      '<p>เปิด <a target="_blank" rel="noopener" href="https://github.com/' + owner + '/' + encodeURIComponent(CFG.crmRepo) + '/settings">หน้าตั้งค่า repository</a> เลื่อนลงล่างสุด แล้วเลือก Change visibility → Private</p>' +
      '<div><button class="btn" data-crm="reload">ตรวจอีกครั้ง</button></div></div>';
    return '<div class="panel form crm-setup"><h2>ตั้งค่าที่เก็บข้อมูลลูกค้า (ทำครั้งเดียว)</h2>' +
      '<p>ชื่อ เบอร์ และเรื่องที่คุยกับลูกค้าจะเก็บใน repository ส่วนตัว แยกจากเว็บที่เป็นสาธารณะ</p><ol>' +
      '<li><a target="_blank" rel="noopener" href="https://github.com/new?owner=' + owner + '&name=' + encodeURIComponent(CFG.crmRepo) + '&visibility=private">สร้าง repository</a> ชื่อ <b class="num">' + repo + '</b> ใต้บัญชี <b class="num">' + esc(CFG.owner) + '</b> เลือก <b>Private</b> แล้วกด Create repository</li>' +
      '<li>เปิด <a target="_blank" rel="noopener" href="https://github.com/settings/personal-access-tokens">รายการ Token</a> กดที่ Token ที่ใช้อยู่ → Edit → ที่ Repository access เพิ่ม <b class="num">' + repo + '</b> แล้วกด Update (ไม่ต้องสร้าง Token ใหม่)</li>' +
      '<li>กลับมากดปุ่มด้านล่าง</li></ol><div><button class="btn" data-crm="reload">ตรวจอีกครั้ง</button></div></div>';
  }

  function views() {
    return '<div class="listbar"><div class="crm-views"><button class="btn ghost sm" data-crm="list" aria-pressed="' + (st.view === 'list') + '">รายชื่อ</button>' +
      '<button class="btn ghost sm" data-crm="day" aria-pressed="' + (st.view === 'day') + '">บันทึกรายวัน</button></div>';
  }
  function list() {
    var dues = st.data.customers.filter(due).length;
    var used = {}; st.data.customers.forEach(function (c) { c.lands.forEach(function (i) { used[i] = 1; }); });
    ctx.lands().forEach(function (l) { used[l.id] = 1; });
    var ids = Object.keys(used).map(Number).sort(function (a, b) { return b - a; });
    return (dues ? '<div class="note">ถึงกำหนดติดตาม ' + dues + ' คน</div>' : '') + views() +
      '<button class="btn" data-crm="new">+ เพิ่มลูกค้า</button></div>' +
      '<div class="listbar"><input id="crm-q" type="search" autocomplete="off" placeholder="ค้นหา ชื่อ เบอร์ หรือเรื่องที่คุย" aria-label="ค้นหาลูกค้า" value="' + esc(st.q) + '">' +
      '<select id="crm-land" aria-label="กรองตามแปลง">' + opt('', 'ทุกแปลง', st.land) + ids.map(function (i) { return opt(i, landName(i), st.land); }).join('') + '</select>' +
      '<select id="crm-status" aria-label="กรองตามสถานะ">' + opt('', 'ทุกสถานะ', st.status) + statusOpts(st.status) + '</select><span id="crm-count" class="muted" role="status"></span></div>' +
      '<div class="tablewrap"><table class="list"><thead><tr><th>ลูกค้า</th><th>แปลงที่สนใจ</th><th>คุยล่าสุด</th><th>ติดตาม</th><th>สถานะ</th><th></th></tr></thead><tbody id="crm-rows"></tbody></table></div>';
  }
  function drawRows() {
    var words = st.q.toLowerCase().split(/\s+/).filter(Boolean), digits = st.q.replace(/[\s-]/g, '');
    var all = st.data.customers, rows = all.filter(function (c) {
      if (st.land && c.lands.indexOf(Number(st.land)) < 0) return false;
      if (st.status && c.status !== st.status) return false;
      var text = [c.name, c.phone, c.line, c.note].concat(c.lands.map(landName), c.logs.map(function (l) { return l.text; })).join(' ').toLowerCase();
      return words.every(function (w) { return text.indexOf(w) >= 0; }) || (/^\d{3,}$/.test(digits) && c.phone.replace(/\D/g, '').indexOf(digits) >= 0);
    }).map(function (c) { return { c: c, last: lastLog(c) }; });
    rows.sort(function (a, b) { return byNew({ date: a.last ? a.last.date : a.c.created, id: a.last ? a.last.id : 0 }, { date: b.last ? b.last.date : b.c.created, id: b.last ? b.last.id : 0 }); });
    document.getElementById('crm-count').textContent = rows.length === all.length ? 'ทั้งหมด ' + all.length + ' คน' : 'พบ ' + rows.length + ' จาก ' + all.length + ' คน';
    document.getElementById('crm-rows').innerHTML = rows.map(function (r) {
      var c = r.c;
      return '<tr><td><b>' + esc(c.name) + '</b><br><small class="muted num">' + esc(c.phone || c.line || '-') + '</small></td>' +
        '<td>' + (c.lands.map(function (i) { return esc(landName(i)); }).join('<br>') || '-') + '</td>' +
        '<td>' + (r.last ? esc(B.fmtDate(r.last.date)) + ' · ' + esc(r.last.ch) + '<br><small class="muted crm-snip">' + esc(r.last.text) + '</small>' : '<span class="muted">ยังไม่มีบันทึก</span>') + '</td>' +
        '<td' + (due(c) ? ' class="crm-due"' : '') + '>' + (c.follow && active(c) ? esc(B.fmtDate(c.follow)) : '-') + '</td>' +
        '<td>' + chip(c.status) + '</td><td><button class="btn sm" data-crm="open" data-id="' + c.id + '">เปิดดู</button></td></tr>';
    }).join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:32px">' + (all.length ? 'ไม่พบลูกค้าที่ตรงกับเงื่อนไข' : 'ยังไม่มีลูกค้า กด "เพิ่มลูกค้า" เพื่อเริ่ม') + '</td></tr>';
  }

  function dayView() {
    return views() + '<label class="crm-daypick" for="crm-day"><input type="hidden" id="crm-day" value="' + esc(st.day) + '" data-datepicker data-clearable data-label="วันที่คุย" data-placeholder="ทุกวัน"></label></div><div id="crm-days"></div>';
  }
  function drawDays() {
    var logs = [];
    st.data.customers.forEach(function (c) { c.logs.forEach(function (l) { if (!st.day || l.date === st.day) logs.push({ id: l.id, date: l.date, l: l, c: c }); }); });
    logs.sort(byNew);
    var html = '', cur = '';
    logs.forEach(function (x) {
      if (x.date !== cur) { html += (cur ? '</div>' : '') + '<div class="panel"><h2>' + esc(B.fmtDate(x.date, true)) + '</h2>'; cur = x.date; }
      html += '<div class="crm-log"><div class="crm-log-h"><b>' + esc(x.c.name) + '</b><span class="muted">' + esc(x.l.ch) + '</span>' + chip(x.c.status) + '<button class="btn ghost sm" data-crm="open" data-id="' + x.c.id + '">เปิดดู</button></div><p>' + esc(x.l.text) + '</p></div>';
    });
    document.getElementById('crm-days').innerHTML = html ? html + '</div>' : '<div class="panel muted">' + (st.day ? 'วันนี้ไม่มีบันทึกการคุย' : 'ยังไม่มีบันทึกการคุย') + '</div>';
  }

  function input(id, label, v, extra) { return '<label for="' + id + '"><span class="lbl">' + label + '</span><input id="' + id + '" value="' + esc(v) + '" ' + (extra || '') + '></label>'; }
  function logFields(g) {
    return '<div class="cols two"><label for="g-date"><span class="lbl">วันที่คุย</span><input type="hidden" id="g-date" value="' + esc(g.date) + '" data-datepicker data-label="วันที่คุย"></label>' +
      '<label for="g-ch"><span class="lbl">ช่องทาง</span><select id="g-ch">' + CHANNEL.map(function (x) { return opt(x, x, g.ch); }).join('') + '</select></label></div>' +
      '<label for="g-text"><span class="lbl">คุยอะไรกันบ้าง</span><textarea id="g-text" rows="4" maxlength="4000" placeholder="เช่น ถามราคาและทางเข้า ขอคิดดูก่อน">' + esc(g.text) + '</textarea></label>';
  }
  function detail() {
    var isNew = st.view === 'new', c = isNew ? null : find(st.data, st.cid), f = st.form, dis = st.busy ? ' disabled' : '';
    var ids = ctx.lands().map(function (l) { return l.id; });
    f.lands.forEach(function (i) { if (ids.indexOf(i) < 0) ids.push(i); });
    ids.sort(function (a, b) { return b - a; });
    var info = '<form id="crm-form"><fieldset' + dis + '><div class="panel form"><h2>' + 'ข้อมูลลูกค้า</h2>' +
      input('c-name', 'ชื่อลูกค้า *', f.name, 'required maxlength="120" autocomplete="off"') +
      '<div class="cols two">' + input('c-phone', 'เบอร์โทร' + (c && c.phone ? ' <a class="crm-call" href="tel:' + esc(c.phone.replace(/[^\d+]/g, '')) + '">โทรออก</a>' : ''), f.phone, 'type="tel" maxlength="40" autocomplete="off"') + input('c-line', 'LINE', f.line, 'maxlength="80" autocomplete="off"') + '</div>' +
      '<div class="cols two"><label for="c-status"><span class="lbl">สถานะ</span><select id="c-status">' + statusOpts(f.status) + '</select></label>' +
      '<label for="c-follow"><span class="lbl">วันนัดติดตาม</span><input type="hidden" id="c-follow" value="' + esc(f.follow) + '" data-datepicker data-clearable data-label="วันนัดติดตาม" data-placeholder="ไม่ได้นัด"></label></div>' +
      '<div><span class="lbl">แปลงที่สนใจ</span><div class="crm-lands">' + (ids.map(function (i) {
        return '<label class="check"><input type="checkbox" data-cland="' + i + '"' + (f.lands.indexOf(i) >= 0 ? ' checked' : '') + '> ' + esc(landName(i)) + '</label>';
      }).join('') || '<span class="muted">ยังไม่มีประกาศ</span>') + '</div></div>' +
      '<label for="c-note"><span class="lbl">หมายเหตุ</span><textarea id="c-note" rows="2" maxlength="2000" placeholder="เช่น งบประมาณ ทำเลที่อยากได้">' + esc(f.note) + '</textarea></label>' +
      (isNew ? '<h2>การคุยครั้งแรก (เว้นว่างได้)</h2>' + logFields(logDraft()) : '') +
      '<div class="acts"><button class="btn" type="submit">' + (st.busy ? 'กำลังบันทึก…' : isNew ? 'บันทึกลูกค้า' : 'บันทึกข้อมูล') + '</button>' +
      (isNew ? '' : '<button class="btn danger" type="button" data-crm="del" data-tip="ลบลูกค้าและบันทึกการคุยทั้งหมด กดสองครั้งเพื่อยืนยัน">ลบลูกค้า</button>') + '</div></div></fieldset></form>';
    var back = '<div class="crm-head"><button class="crm-back" data-crm="back"' + dis + '>← ' + (st.from === 'day' ? 'บันทึกรายวัน' : 'ลูกค้าทั้งหมด') + '</button>' +
      '<span class="muted" aria-hidden="true">/</span><h1>' + (c ? esc(c.name) : 'เพิ่มลูกค้า') + '</h1></div>';
    if (st.back && !st.busy) back += '<div class="note">มีสิ่งที่พิมพ์ไว้แต่ยังไม่บันทึก ระบบเก็บไว้ให้แล้ว <button type="button" class="btn ghost sm" data-crm="discard">ทิ้งที่พิมพ์ไว้</button></div>';
    if (isNew) return back + '<div class="crm-one">' + info + '</div>';
    var logs = c.logs.slice().sort(byNew).map(function (l) {
      return '<div class="crm-log"><div class="crm-log-h"><b>' + esc(B.fmtDate(l.date, true)) + '</b><span class="muted">' + esc(l.ch) + '</span><span class="crm-log-a">' +
        '<button class="btn ghost sm" data-crm="editlog" data-id="' + l.id + '"' + dis + '>แก้ไข</button><button class="btn danger sm" data-crm="dellog" data-id="' + l.id + '" data-tip="กดสองครั้งเพื่อยืนยันการลบ"' + dis + '>ลบ</button></span></div><p>' + esc(l.text) + '</p></div>';
    }).join('');
    return back + '<div class="crm-two"><div><form id="crm-log"><fieldset' + dis + '><div class="panel form"><h2>' + (st.editLog ? 'แก้ไขบันทึก' : 'บันทึกการคุย') + '</h2>' + logFields(st.editLog || logDraft()) +
      '<div class="acts"><button class="btn" type="submit">' + (st.busy ? 'กำลังบันทึก…' : st.editLog ? 'บันทึกการแก้ไข' : 'เพิ่มบันทึก') + '</button>' + (st.editLog ? '<button class="btn ghost" type="button" data-crm="canceledit">ยกเลิก</button>' : '') + '</div></div></fieldset></form>' +
      '<div class="panel"><h2>ประวัติการคุย (' + c.logs.length + ')</h2>' + (logs || '<p class="muted" style="margin:0">ยังไม่มีบันทึก</p>') + '</div></div>' + info + '</div>';
  }

  // ---------- events ----------
  // เก็บค่าที่กำลังพิมพ์ไว้เสมอ ข้อความจึงไม่หายเมื่อบันทึกไม่สำเร็จหรือสลับแท็บ
  function readForms() {
    if (document.getElementById('crm-form')) {
      var f = st.form;
      f.name = val('c-name'); f.phone = val('c-phone'); f.line = val('c-line'); f.note = val('c-note'); f.status = val('c-status'); f.follow = val('c-follow');
      f.lands = Array.prototype.filter.call(document.querySelectorAll('[data-cland]'), function (x) { return x.checked; }).map(function (x) { return Number(x.dataset.cland); });
    }
    if (document.getElementById('g-text')) { var g = st.editLog || logDraft(); g.date = val('g-date') || today(); g.ch = val('g-ch'); g.text = document.getElementById('g-text').value; }
  }
  function onInput(e) {
    if (!e.target.closest('#crm') || st.state !== 'ready') return;
    var t = e.target;
    if (t.id === 'crm-q') { st.q = t.value; drawRows(); }
    else if (t.id === 'crm-land') { st.land = t.value; drawRows(); }
    else if (t.id === 'crm-status') { st.status = t.value; drawRows(); }
    else if (t.id === 'crm-day') { st.day = t.value; drawDays(); }
    else readForms();
  }
  function putLog(d, c, g) {
    var l = byUid(c.logs, g.uid);
    if (!l) { l = { id: d.nextLog++, uid: g.uid }; c.logs.push(l); }
    l.date = g.date; l.ch = g.ch; l.text = g.text;
  }
  function onSubmit(e) {
    if (e.target.id !== 'crm-form' && e.target.id !== 'crm-log') return;
    e.preventDefault(); if (st.busy) return;
    readForms();
    var cid = st.cid, f = JSON.parse(JSON.stringify(st.form)), g;
    if (e.target.id === 'crm-form') {
      if (!f.name) { st.error = 'กรุณากรอกชื่อลูกค้า'; draw(); return; }
      if (st.view === 'new') {
        g = JSON.parse(JSON.stringify(logDraft())); g.text = g.text.trim();
        var newId, h = st.forms['new'];
        save(function (d) {
          // กดบันทึกซ้ำหลังเน็ตหลุด: ถ้ารอบก่อนเข้าไปแล้วให้แก้คนเดิม ไม่เพิ่มคนใหม่
          var c = byUid(d.customers, h.uid);
          if (!c) { c = { id: d.nextId++, uid: h.uid, created: today(), updated: today(), logs: [] }; d.customers.push(c); }
          newId = c.id; Object.assign(c, f);
          if (g.text) putLog(d, c, g);
        }, 'Add customer', 'เพิ่มลูกค้าแล้ว', function () { delete st.logs['new']; delete st.forms['new']; open(newId); });
      } else save(function (d) {
        // เขียนเฉพาะช่องที่แก้ ช่องอื่นอาจถูกแก้จากเครื่องอื่นไปแล้ว
        var c = must(d, cid), h = st.forms[cid], keys = changed(h), bad = clashes(h, c);
        if (bad.length) { var e = fail('clash'); e.text = 'ยังไม่ได้บันทึก · ' + clashText(c, bad); throw e; }
        keys.forEach(function (k) { c[k] = f[k]; }); if (keys.length) c.updated = today();
      }, 'Update customer ' + cid, 'บันทึกข้อมูลลูกค้าแล้ว');
      return;
    }
    var ed = st.editLog; g = JSON.parse(JSON.stringify(ed || logDraft())); g.text = g.text.trim();
    if (!g.text) { st.error = 'กรุณากรอกว่าคุยอะไรกันบ้าง'; draw(); return; }
    st.error = '';
    if (ed) save(function (d) {
      var l = must(d, cid).logs.filter(function (x) { return x.id === g.id; })[0]; if (!l) throw fail('gone');
      l.date = g.date; l.ch = g.ch; l.text = g.text;
    }, 'Edit log ' + g.id, 'แก้ไขบันทึกแล้ว', function () { st.editLog = null; delete st.edits[cid]; });
    else save(function (d) { putLog(d, must(d, cid), g); }, 'Add log for customer ' + cid, 'บันทึกการคุยแล้ว', function () { delete st.logs[cid]; });
  }
  function open(id) { st.view = 'detail'; st.cid = id; openForm(id, toForm(find(st.data, id))); st.editLog = st.edits[id] || null; st.error = ''; }
  function armed(b, text) {
    if (b.classList.contains('armed')) return true;
    b.classList.add('armed'); b.textContent = 'ยืนยันลบ';
    setTimeout(function () { if (b.isConnected) { b.classList.remove('armed'); b.textContent = text; } }, 4000);
    return false;
  }
  function onClick(e) {
    var b = e.target.closest('[data-crm]'); if (!b || b.disabled) return;
    var a = b.dataset.crm, id = Number(b.dataset.id), cid = st.cid;
    if (a === 'reload') { load(); return; }
    if (st.busy) return;
    if (a === 'del') { if (armed(b, 'ลบลูกค้า')) save(function (d) { d.customers = d.customers.filter(function (c) { return c.id !== cid; }); }, 'Delete customer ' + cid, 'ลบลูกค้าแล้ว', function () { st.view = 'list'; st.cid = null; }); return; }
    if (a === 'dellog') { if (armed(b, 'ลบ')) save(function (d) { var c = must(d, cid); c.logs = c.logs.filter(function (l) { return l.id !== id; }); }, 'Delete log ' + id, 'ลบบันทึกแล้ว', function () { if (st.editLog && st.editLog.id === id) st.editLog = null; }); return; }
    if (a === 'open') { st.from = st.view; open(id); }
    else if (a === 'new') { st.from = 'list'; st.view = 'new'; st.cid = null; st.editLog = null; st.error = ''; openForm('new', { name: '', phone: '', line: '', status: 'talking', follow: '', note: '', lands: st.land ? [Number(st.land)] : [] }); }
    else if (a === 'discard') { var dk = st.view === 'new' ? 'new' : cid; delete st.forms[dk]; if (dk === 'new') { delete st.logs['new']; openForm('new', { name: '', phone: '', line: '', status: 'talking', follow: '', note: '', lands: [] }); } else open(cid); }
    else if (a === 'editlog') { st.editLog = st.edits[cid] = Object.assign({}, find(st.data, cid).logs.filter(function (l) { return l.id === id; })[0]); }
    else if (a === 'canceledit') { st.editLog = null; delete st.edits[cid]; }
    else if (a === 'back') { st.view = st.from || 'list'; st.cid = null; st.error = ''; }
    else { st.view = a; st.error = ''; }
    draw(); if (a !== 'canceledit') window.scrollTo(0, 0);
  }

  window.CRM = {
    STATUS: STATUS,
    info: function () { return { state: st.state, data: st.data, error: st.error }; },
    dirty: isDirty,
    // ให้ admin.js เก็บประกาศที่ซ่อนไว้ใน repo ส่วนตัวเดียวกัน (ตรวจว่าเป็น Private ก่อนทุกครั้ง)
    readFile: readFile, errText: errText,
    writeFile: function (file, data, sha, msg) { return checkRepo().then(function () { return writeFile(file, data, sha, msg); }); },
    ensure: function () { if (st.state === 'idle') load(); },
    show: function (id) { if (st.busy || !st.data || !find(st.data, id)) return; st.from = 'list'; open(id); },
    filter: function (land, status) { if (st.busy) return; st.view = 'list'; st.cid = null; st.q = ''; st.land = land; st.status = status; },
    init: function (app, c) { ctx = c; app.addEventListener('input', onInput); app.addEventListener('change', onInput); app.addEventListener('submit', onSubmit); app.addEventListener('click', onClick); },
    html: function () { return '<div id="crm"></div>'; },
    mount: function () { if (!document.getElementById('crm')) return; if (st.state === 'idle') load(); else draw(); },
    reload: function () { if (!st.busy) load(); },
    reset: reset
  };
})();
