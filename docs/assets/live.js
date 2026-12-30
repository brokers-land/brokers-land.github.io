/* ส่งสำเนาข้อมูลสาธารณะไป Firebase เพื่อให้หน้าลูกค้าที่เปิดค้างอยู่เปลี่ยนทันที (หน้า admin)
   GitHub ยังเป็นที่เก็บหลัก ส่วนนี้เสียเมื่อไหร่เว็บก็ยังทำงานแบบเดิม
   เก็บที่ /live = { rev, data } โดย data คือเนื้อหา site.json ทั้งไฟล์เป็นข้อความ */
(function () {
  'use strict';
  var B = window.BL, esc = B.esc, F = (window.BL_CONFIG || {}).firebase || {};
  var URL_ = String(F.url || '').replace(/\/+$/, ''), KEY = F.apiKey || '';
  var SAVED = 'bl-firebase';
  var ready = !!(URL_ && KEY);
  var auth = null;      // { uid, email, refresh, id, until }
  var state = 'out';    // out = ยังไม่เชื่อม, on = ใช้ได้, denied = กฎไม่ให้เขียน, error = ส่งไม่สำเร็จ
  var msg = '', busy = false, sending = false, latest = null, sent = 0, timer = null, tries = 0;

  function store() { try { return localStorage.getItem('bl-admin-token') ? localStorage : sessionStorage; } catch (e) { return null; } }
  function remember() { var s = store(); if (s) try { s.setItem(SAVED, JSON.stringify({ uid: auth.uid, email: auth.email, refresh: auth.refresh })); } catch (e) {} }
  function forget() { auth = null; state = 'out'; try { localStorage.removeItem(SAVED); sessionStorage.removeItem(SAVED); } catch (e) {} }

  function post(url, type, body) {
    return fetch(url + '?key=' + encodeURIComponent(KEY), { method: 'POST', headers: { 'Content-Type': type }, body: body }).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) { var e = new Error((j.error && j.error.message) || r.status); e.status = r.status; throw e; } return j; });
    });
  }
  function signIn(email, pass) {
    return post('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', 'application/json', JSON.stringify({ email: email, password: pass, returnSecureToken: true })).then(function (j) {
      auth = { uid: j.localId, email: j.email || email, refresh: j.refreshToken, id: j.idToken, until: Date.now() + (B.n(j.expiresIn) - 120) * 1000 };
      remember();
    });
  }
  function idToken() {
    if (auth.id && Date.now() < auth.until) return Promise.resolve(auth.id);
    var a = auth;
    return post('https://securetoken.googleapis.com/v1/token', 'application/x-www-form-urlencoded', 'grant_type=refresh_token&refresh_token=' + encodeURIComponent(a.refresh)).then(function (j) {
      a.id = j.id_token; a.refresh = j.refresh_token || a.refresh; a.until = Date.now() + (B.n(j.expires_in) - 120) * 1000;
      if (auth === a) remember();
      return a.id;
    }, function (e) { if (e.status === 400 || e.status === 403) e.expired = true; throw e; });
  }

  function send() {
    if (!ready || !auth || sending || !latest || sent >= latest.rev) return Promise.resolve();
    clearTimeout(timer);
    var now = latest, a = auth; sending = true;
    return idToken().then(function (t) {
      return fetch(URL_ + '/live.json?print=silent&auth=' + encodeURIComponent(t), { method: 'PUT', body: JSON.stringify({ rev: now.rev, data: now.text }) });
    }).then(function (r) {
      if (!r.ok) { var e = new Error(r.status); e.status = r.status; e.denied = r.status === 401 || r.status === 403; throw e; }
      if (auth !== a) return;
      sent = now.rev; state = 'on'; msg = ''; tries = 0;
    }).catch(function (e) {
      if (auth !== a) return;
      if (e.expired) { forget(); msg = 'การเชื่อมต่อหมดอายุ กรุณาใส่รหัสใหม่'; }
      else if (e.denied) { state = 'denied'; msg = ''; }
      else {
        state = 'error'; msg = 'ส่งข้อมูลไป Firebase ไม่สำเร็จ ระบบจะลองใหม่เอง';
        timer = setTimeout(send, Math.min(60000, 5000 * Math.pow(2, tries++)));
      }
    }).then(function () { sending = false; draw(); if (state === 'on') return send(); });
  }
  // text ต้องเป็นข้อมูลสาธารณะเท่านั้น
  function publish(rev, text) { latest = { rev: rev, text: text }; return send(); }

  // เรียกเมื่อโหลดข้อมูลล่าสุดแล้ว: ถ้า Firebase เก่ากว่าให้ส่งให้ทัน
  function start(rev, text) {
    if (!ready) return Promise.resolve();
    if (!auth) {
      try { var s = JSON.parse(sessionStorage.getItem(SAVED) || localStorage.getItem(SAVED) || 'null'); if (s && s.refresh) auth = s; } catch (e) {}
    }
    latest = { rev: rev, text: text };
    if (!auth) return Promise.resolve();
    return fetch(URL_ + '/live/rev.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : 0; }).catch(function () { return 0; }).then(function (have) {
      if (B.n(have) >= rev) { sent = rev; state = 'on'; draw(); return; }
      return send();
    });
  }

  function rules() {
    var me = "auth !== null && auth.uid === '" + auth.uid + "'";
    return JSON.stringify({ rules: { '.read': false, '.write': false, live: { '.read': true, '.write': me, '.validate': "newData.hasChildren(['rev', 'data'])", rev: { '.validate': "newData.isNumber() && (!data.exists() || newData.val() >= data.val())" }, data: { '.validate': 'newData.isString() && newData.val().length < 3000000' }, $other: { '.validate': false } } } }, null, 2);
  }

  function html() {
    if (!ready) return '';
    var h = '<h2>อัปเดตหน้าลูกค้าทันที (Firebase)</h2>', dis = busy ? ' disabled' : '';
    var err = msg ? '<div class="note err" role="alert">' + esc(msg) + '</div>' : '';
    if (!auth) return '<form class="panel form" id="liveform" novalidate>' + h + '<p class="muted" style="margin:0">เชื่อมครั้งเดียวในเครื่องนี้ แล้วหน้าที่ลูกค้าเปิดค้างไว้จะเปลี่ยนเองทุกครั้งที่บันทึก</p>' + err +
      '<div class="cols two"><label for="fb-email">อีเมลที่สร้างใน Firebase<input id="fb-email" type="email" autocomplete="username"></label>' +
      '<label for="fb-pass">รหัสผ่าน<input id="fb-pass" type="password" autocomplete="current-password"></label></div>' +
      '<div class="acts"><button class="btn" type="submit"' + dis + '>' + (busy ? 'กำลังเชื่อม…' : 'เชื่อมต่อ') + '</button></div></form>';
    var off = '<button type="button" class="btn ghost" data-live="off">เลิกเชื่อมในเครื่องนี้</button>';
    if (state === 'denied') return '<div class="panel form">' + h + '<div class="note err" role="alert">เข้าสู่ระบบแล้ว แต่กฎของ Firebase ยังไม่อนุญาตให้บัญชีนี้เขียน</div>' +
      '<label for="fb-rules">คัดลอกกฎนี้ไปวางใน Firebase: Realtime Database → Rules แล้วกด Publish<textarea id="fb-rules" rows="10" readonly spellcheck="false">' + esc(rules()) + '</textarea></label>' +
      '<div class="acts"><button type="button" class="btn" data-live="copy">คัดลอกกฎ</button><button type="button" class="btn ghost" data-live="retry"' + dis + '>วางแล้ว ลองอีกครั้ง</button>' + off + '</div></div>';
    return '<div class="panel form">' + h + err + '<p style="margin:0">' + (state === 'on' ? '✓ เชื่อมแล้ว' : 'กำลังตรวจการเชื่อมต่อ…') + ' <span class="muted">' + esc(auth.email) + '</span></p><div class="acts">' +
      (state === 'error' ? '<button type="button" class="btn" data-live="retry"' + dis + '>ลองอีกครั้ง</button>' : '') + off + '</div></div>';
  }
  function draw() { var el = document.getElementById('livepanel'); if (el && !(document.getElementById('fb-pass') && !auth && !msg && !busy)) el.innerHTML = html(); }

  function connect(email, pass) {
    if (busy) return Promise.resolve();
    if (!email || !pass) { msg = 'กรุณาใส่อีเมลและรหัสผ่าน'; draw(); return Promise.resolve(); }
    busy = true; msg = ''; draw();
    return signIn(email, pass).then(function () { state = 'wait'; sent = 0; return send(); }, function (e) {
      msg = /INVALID|NOT_FOUND|PASSWORD/.test(e.message) ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' : /TOO_MANY/.test(e.message) ? 'ลองผิดหลายครั้งเกินไป รอสักครู่แล้วลองใหม่' :
        /NOT_ALLOWED|CONFIGURATION/.test(e.message) ? 'ยังไม่ได้เปิดการเข้าสู่ระบบแบบ Email/Password ใน Firebase' : 'เชื่อมต่อ Firebase ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง';
    }).then(function () { busy = false; draw(); var p = document.getElementById('fb-email'); if (p && !auth) p.value = email; });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-live]'); if (!b) return;
    var a = b.dataset.live;
    if (a === 'off') { clearTimeout(timer); forget(); msg = ''; var el = document.getElementById('livepanel'); if (el) el.innerHTML = html(); }
    if (a === 'retry') { sent = 0; msg = ''; send(); }
    if (a === 'copy') {
      var t = document.getElementById('fb-rules'); t.select();
      try { navigator.clipboard.writeText(t.value).then(function () { B.toast('คัดลอกแล้ว'); }, function () { document.execCommand('copy'); }); } catch (er) { document.execCommand('copy'); }
    }
  });

  window.LIVE = {
    start: start, publish: publish, connect: connect, html: html,
    reset: function () { clearTimeout(timer); forget(); latest = null; sent = 0; msg = ''; },
    problem: function () { return ready && auth && (state === 'denied' || state === 'error'); }
  };
})();
