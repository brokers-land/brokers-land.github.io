/* หน้าผู้ดูแล: แก้ไขประกาศและตั้งค่า แล้วบันทึกลง GitHub (GitHub Pages จะอัปเดตเว็บให้เอง) */
(function () {
  'use strict';
  var B = window.BL, esc = B.esc, n = B.n, fmt = B.fmt;
  var CFG = window.BL_CONFIG || {};
  var API = 'https://api.github.com';
  var DIR = CFG.dir ? CFG.dir.replace(/\/+$/, '') + '/' : '';
  var DATA_PATH = DIR + 'data/site.json';
  var TOKEN_KEY = 'bl-admin-token';

  var app = document.getElementById('app');
  var token = '';
  var STATE = null, S = null, dataSha = null;
  var ui = { tab: window.DASH && window.CRM ? 'home' : 'lands', q: '', edit: false, key: '', drafts: {}, site: null, pending: [], saving: '', busy: false, error: '' };

  // ---------- GitHub API ----------
  function gh(method, path, body) {
    return fetch(API + path, {
      method: method,
      headers: { 'Authorization': 'Bearer ' + token, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store'
    }).then(function (r) {
      if (r.status === 204) return null;
      return r.json().then(function (j) { if (!r.ok) { var e = new Error(j.message || r.status); e.status = r.status; throw e; } return j; });
    });
  }
  var repoPath = '/repos/' + encodeURIComponent(CFG.owner) + '/' + encodeURIComponent(CFG.repo);

  function b64ToText(b64) {
    var bin = atob(b64.replace(/\s/g, '')), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  // ---------- ข้อมูลที่ซ่อนจากลูกค้า ----------
  // site.json เป็นสาธารณะ จึงมีเฉพาะสิ่งที่ลูกค้าเห็นได้ ประกาศที่ซ่อนและราคาที่ปิดไว้เก็บใน hidden.json ของ repo ส่วนตัว
  var HIDDEN = 'hidden.json';
  var PRIV = null; // { rev, lands, prices, sha } หรือ { err } ถ้าอ่าน repo ส่วนตัวไม่ได้
  function privContent(p) { return JSON.stringify([p.lands, p.prices]); }
  function loadHidden() {
    if (!window.CRM || !CFG.crmRepo) return Promise.resolve({ lands: [], prices: {}, err: 'ยังไม่ได้ตั้งค่า repository ส่วนตัว' });
    return window.CRM.readFile(HIDDEN, {}).then(function (r) {
      return { rev: r.data.rev, lands: r.data.lands || [], prices: r.data.prices || {}, sha: r.sha };
    }, function (e) {
      if (!e.code && e.status !== 403) throw e; // เน็ตหรือ Token มีปัญหา: ถือว่าโหลดไม่สำเร็จทั้งชุด
      return { lands: [], prices: {}, err: window.CRM.errText(e) };
    });
  }
  // รวมสองไฟล์ให้หน้า admin เห็นครบ ถ้าประกาศอยู่ทั้งสองที่ให้ยึดไฟล์สาธารณะ
  function merge(pub, priv) {
    var ids = {};
    pub.lands.forEach(function (l) { ids[l.id] = 1; if (!('price' in l)) l.price = priv.prices[l.id] || 0; });
    pub.lands = pub.lands.concat(clone(priv.lands.filter(function (l) { return !ids[l.id]; })));
    pub.lands.forEach(function (l) { pub.nextId = Math.max(pub.nextId, l.id + 1); });
    return pub;
  }
  function split(all) {
    var pub = clone(all), priv = { lands: [], prices: {} };
    pub.lands = pub.lands.filter(function (l) { if (!l.published) priv.lands.push(l); return l.published; });
    if (pub.settings.showPrice === false) pub.lands.forEach(function (l) { if (n(l.price)) priv.prices[l.id] = l.price; delete l.price; });
    return { pub: pub, priv: priv };
  }
  function putHidden(p, rev) {
    if (privContent(p) === privContent(PRIV)) return Promise.resolve();
    return window.CRM.writeFile(HIDDEN, { rev: rev, lands: p.lands, prices: p.prices }, PRIV.sha, 'Update hidden listings').then(function (sha) {
      PRIV = { rev: rev, lands: p.lands, prices: p.prices, sha: sha };
    }, function (e) {
      if (e.status === 409 || e.status === 422) e.conflict = true;
      else if (!e.status && !e.code) e.unsure = true;
      else if (e.status !== 401) e.hidden = window.CRM.errText(e);
      throw e;
    });
  }

  function loadData() {
    var priv;
    return loadHidden().then(function (p) { priv = p; return gh('GET', repoPath + '/contents/' + DATA_PATH + '?ref=' + encodeURIComponent(CFG.branch)); }).then(function (f) {
      // ไฟล์เกิน 1MB GitHub ไม่ส่งเนื้อหามาด้วย ต้องขอผ่าน blobs
      return f.content ? f : gh('GET', repoPath + '/git/blobs/' + f.sha);
    }).then(function (f) {
      var data = JSON.parse(b64ToText(f.content));
      var inPub = {}; data.lands.forEach(function (l) { inPub[l.id] = 1; });
      dataSha = f.sha; PRIV = priv; STATE = merge(data, priv); S = STATE.settings;
      // การบันทึกครั้งก่อนที่ไม่รู้ผล (เน็ตหลุด): ถ้าเข้าไปแล้วให้ปิดร่างนั้น จะได้ไม่บันทึกซ้ำ
      var tried = ui.pending; ui.pending = [];
      tried.forEach(function (p) {
        // ประกาศที่ซ่อนถูกเขียนลง repo ส่วนตัวก่อน จึงอาจเข้าแล้วแม้ไฟล์สาธารณะยังไม่เปลี่ยน
        if (p.rev !== STATE.rev && !(p.rev === PRIV.rev && p.item && findLand(p.item) && !inPub[p.item])) return;
        capture(); if (p.done) p.done(); B.toast('ข้อมูลที่บันทึกก่อนหน้านี้เข้าเรียบร้อยแล้ว');
      });
      rebaseAll();
      if (window.LIVE) window.LIVE.start(STATE.rev || 0, pubText(STATE));
    });
  }
  // ข้อมูลเฉพาะส่วนที่ลูกค้าเห็นได้
  function pubText(state) { return JSON.stringify(split(state).pub); }

  // บันทึกทุกอย่างใน 1 commit: site.json + หน้าของแต่ละแปลง + รูปใหม่ + ลบรูปและหน้าที่ไม่ใช้แล้ว
  function commit(next, newImages, removedPaths, message) {
    var parts = split(next), final = parts.priv;
    var pages = {}, root = window.LANDPAGE.siteUrl(CFG);
    parts.pub.lands.forEach(function (l) { pages[l.id + '.html'] = window.LANDPAGE.html(l, parts.pub.settings, root); });
    var head, baseTree, newSha, oldPages = [], known = dataSha; // จำเลขชุดข้อมูลตอนเริ่ม ใช้ตรวจว่ามีใครแก้ไปก่อนหรือไม่
    var ref = 'heads/' + encodeURIComponent(CFG.branch);
    function blob(content, encoding) { return gh('POST', repoPath + '/git/blobs', { content: content, encoding: encoding }); }
    function early(p) { p.catch(function () {}); return p; } // ผิดพลาดก็ไปแจ้งตอนที่รอผล
    function siteBlob() { return blob(JSON.stringify(parts.pub, null, 1) + '\n', 'utf-8'); }
    // ขั้นที่ไม่ต้องรอกันส่งพร้อมกัน จะได้บันทึกเร็ว: รูปส่งเลย ส่วน site.json ส่งเลยเฉพาะเมื่อไม่มีอะไรต้องเขียนลงที่ซ่อนก่อน
    var imgBlobs = newImages.map(function (img) { return early(blob(img.data.split(',')[1], 'base64')); });
    var dataBlob = privContent(final) === privContent(PRIV) ? early(siteBlob()) : null;
    return gh('GET', repoPath + '/git/ref/' + ref).then(function (r) {
      head = r.object.sha;
      return Promise.all([
        gh('GET', repoPath + '/git/commits/' + head),
        gh('GET', repoPath + '/contents/' + DATA_PATH + '?ref=' + head),
        // ลบได้เฉพาะไฟล์ที่มีอยู่จริง ไม่งั้น GitHub จะไม่รับทั้งชุด
        gh('GET', repoPath + '/contents/' + DIR + 'land?ref=' + head).catch(function (err) { if (err.status === 404) return []; throw err; })
      ]);
    }).then(function (got) {
      baseTree = got[0].tree.sha;
      if (got[1].sha !== known) { var e = new Error('conflict'); e.conflict = true; throw e; }
      oldPages = got[2].map(function (f) { return f.name; }).filter(function (f) { return /^\d+\.html$/.test(f); });
      // เขียนที่ซ่อนก่อนเสมอ และยังไม่ลบของที่กำลังจะเปิดให้เห็น ถ้าขั้นต่อไปพลาดข้อมูลจะไม่หาย
      if (PRIV.err) {
        if (!final.lands.length && next.settings.showPrice !== false && S.showPrice !== false) return;
        var no = new Error('hidden'); no.hidden = PRIV.err; throw no;
      }
      var shown = {}; parts.pub.lands.forEach(function (l) { shown[l.id] = 1; });
      var keep = { lands: final.lands.concat(PRIV.lands.filter(function (l) { return shown[l.id]; })), prices: clone(final.prices) };
      if (next.settings.showPrice !== false) Object.keys(PRIV.prices).forEach(function (id) { if (shown[id]) keep.prices[id] = PRIV.prices[id]; });
      return putHidden(keep, next.rev);
    }).then(function () {
      return Promise.all([dataBlob || siteBlob()].concat(imgBlobs));
    }).then(function (blobs) {
      var shas = blobs.map(function (b) { return b.sha; });
      newSha = shas[0];
      var entries = shas.map(function (sha, i) { return { path: i ? DIR + newImages[i - 1].path : DATA_PATH, mode: '100644', type: 'blob', sha: sha }; });
      Object.keys(pages).forEach(function (f) { entries.push({ path: DIR + 'land/' + f, mode: '100644', type: 'blob', content: pages[f] }); });
      oldPages.forEach(function (f) { if (!pages[f]) entries.push({ path: DIR + 'land/' + f, mode: '100644', type: 'blob', sha: null }); });
      removedPaths.forEach(function (p) { entries.push({ path: DIR + p, mode: '100644', type: 'blob', sha: null }); });
      return gh('POST', repoPath + '/git/trees', { base_tree: baseTree, tree: entries });
    }).then(function (tree) {
      return gh('POST', repoPath + '/git/commits', { message: message, tree: tree.sha, parents: [head] });
    }).then(function (c) {
      return gh('PATCH', repoPath + '/git/refs/' + ref, { sha: c.sha, force: false }).catch(function (err) {
        if (err.status && err.status < 500) throw err;
        // คำตอบหายกลางทาง: ถาม GitHub ว่าบันทึกเข้าไปแล้วหรือยัง
        return gh('GET', repoPath + '/git/ref/' + ref).then(function (r) { return r.object.sha; }, function () { err.unsure = true; throw err; })
          .then(function (sha) { if (sha !== c.sha) throw err; });
      });
    }).then(function () {
      dataSha = newSha; STATE = next; S = next.settings;
      newImages.forEach(function (img) { justSaved[img.path] = img.data; });
      // เก็บกวาดสำเนาที่เปิดให้เห็นแล้ว ถ้าไม่สำเร็จไม่เป็นไร การบันทึกครั้งหน้าจะทำให้เอง
      if (!PRIV.err) return putHidden(final, next.rev).catch(function () {});
    });
  }

  // ---------- ร่างที่ยังไม่บันทึก ----------
  // แต่ละร่างเก็บ { d: ค่าที่พิมพ์, base: ค่าตอนเปิด, wait: จำนวนชุดรูปที่กำลังย่อ } ไว้จนกว่าจะบันทึกหรือกดยกเลิก
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function norm(v) { return v == null || (Array.isArray(v) && !v.length) ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v).replace(/\r\n/g, '\n').trim(); }
  function same(a, b) { return norm(a) === norm(b); }
  function holder(o) { return { d: clone(o), base: clone(o), wait: 0 }; }
  function dirty(h) { return !!h && (h.wait > 0 || Object.keys(h.d).some(function (k) { return !same(h.d[k], h.base[k]); })); }
  function anyDirty() {
    capture();
    return dirty(ui.site) || Object.keys(ui.drafts).some(function (k) { return dirty(ui.drafts[k]); }) || !!(window.CRM && window.CRM.dirty());
  }
  function capture() {
    var f = document.getElementById('landform'), h = f && ui.drafts[f.dataset.key];
    if (h) readDraft(h.d);
    if (ui.site) readSite(ui.site.d);
  }
  // ข้อมูลบน GitHub เปลี่ยน: ช่องที่ไม่ได้แก้ใช้ค่าใหม่ ช่องที่แก้ไว้คงค่าที่พิมพ์ คืน true ถ้าช่องเดียวกันถูกแก้ทั้งสองฝั่ง
  function rebase(h, latest) {
    var clash = false;
    Object.keys(latest).forEach(function (k) {
      if (same(h.d[k], h.base[k])) h.d[k] = clone(latest[k]);
      else if (!same(latest[k], h.base[k]) && !same(latest[k], h.d[k])) clash = true;
    });
    Object.keys(h.d).forEach(function (k) { if (!(k in latest) && same(h.d[k], h.base[k])) delete h.d[k]; });
    h.base = clone(latest);
    return clash;
  }
  function rebaseAll() {
    capture();
    var hit = [];
    Object.keys(ui.drafts).forEach(function (k) { var l = k !== 'new' && findLand(Number(k)); if (l && rebase(ui.drafts[k], l)) hit.push('ประกาศ ' + B.code(l)); });
    if (ui.site && rebase(ui.site, S)) hit.push('ตั้งค่าเว็บไซต์');
    ui.fresh = true; // หน้าจอยังเป็นค่าเก่า ห้ามอ่านกลับมาทับร่าง
    if (hit.length) ui.error = hit.join(', ') + ' ถูกแก้จากที่อื่นในช่องเดียวกับที่คุณแก้ค้างไว้ ตรวจให้แน่ใจก่อนบันทึก เพราะค่าที่คุณพิมพ์จะทับของเดิม';
  }

  // หน้าเว็บจริงใช้เวลา 1–2 นาทีกว่ารูปใหม่จะขึ้น ระหว่างนั้นใช้รูปที่อยู่ในเครื่อง ถ้าไม่มีให้ดึงจาก GitHub โดยตรง
  var justSaved = {};
  function imgSrc(img) { return (typeof img === 'string' && justSaved[img]) || B.imgSrc(img); }
  function thumb(l) { var src = l.images && l.images.length ? imgSrc(l.images[0]) : ''; return src ? '<img src="' + esc(src) + '" alt="" loading="lazy">' : B.noPhoto(); }
  app.addEventListener('error', function (e) {
    var el = e.target, src = el.tagName === 'IMG' ? el.getAttribute('src') : '';
    if (/^uploads\//.test(src)) el.src = 'https://raw.githubusercontent.com/' + [CFG.owner, CFG.repo, CFG.branch].map(encodeURIComponent).join('/') + '/' + DIR + src;
    else if (src) el.outerHTML = B.noPhoto();
  }, true);

  function imagePaths(state) {
    var s = {};
    state.lands.forEach(function (l) { (l.images || []).forEach(function (i) { if (typeof i === 'string') s[i] = 1; }); });
    return s;
  }

  // หลังบันทึก: เฝ้าดูไฟล์บนเว็บเงียบ ๆ แจ้ง admin เฉพาะเมื่อผิดปกติ (ลูกค้าเห็นข้อมูลใหม่จาก GitHub ไปแล้ว)
  var watchTimer = null, hideTimer = null;
  function setLive(state, text) {
    var el = document.getElementById('live');
    ui.live = { state: state, text: text };
    if (el) { el.className = 'note' + (state === 'err' ? ' err' : ''); el.textContent = text; el.hidden = !text; }
  }
  function watchLive(rev) {
    clearTimeout(watchTimer);
    var started = Date.now();
    setLive('ok', '✓ บันทึกแล้ว ลูกค้าเปิดหน้าเว็บก็เห็นข้อมูลใหม่เลย');
    clearTimeout(hideTimer); hideTimer = setTimeout(function () { setLive('', ''); }, 6000);
    (function check() {
      fetch('data/site.json?v=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
        if (d.rev === rev) return; // ไฟล์บนเว็บตามทันแล้ว ไม่ต้องบอกอะไร
        throw new Error('old');
      }).catch(function () {
        if (Date.now() - started > 6 * 60 * 1000) { setLive('err', 'บันทึกแล้ว แต่ตัวอย่างลิงก์ใน LINE ยังไม่พร้อม รออีกสักครู่ก่อนส่งลิงก์'); return; }
        watchTimer = setTimeout(check, 6000);
      });
    })();
  }

  // key = ฟอร์มที่กำลังบันทึก (ล็อกไว้ระหว่างบันทึก), done = ทำเมื่อบันทึกสำเร็จ
  function save(next, msg, commitMsg, key, done, item) {
    if (ui.busy) return;
    next.rev = Date.now();
    // รูปใหม่ (ยังเป็น data URL) → แปลงเป็นไฟล์ใน uploads/
    var newImages = [];
    next.lands.forEach(function (l) {
      l.images = (l.images || []).map(function (img) {
        if (img && typeof img === 'object') { newImages.push(img); return img.path; }
        return img;
      });
    });
    var before = imagePaths(STATE), after = imagePaths(next);
    var removed = Object.keys(before).filter(function (p) { return !after[p] && /^uploads\/[\w.-]+$/.test(p); });
    ui.busy = true; ui.saving = key || ''; ui.error = ''; render();
    return commit(next, newImages, removed, commitMsg || msg).then(function () {
      var wasEdit = ui.edit;
      ui.busy = false; ui.saving = ''; ui.pending = [];
      capture(); if (done) done(); rebaseAll(); render();
      if (wasEdit && !ui.edit) window.scrollTo(0, 0);
      B.toast(msg);
      // ส่งข้อมูลชุดใหม่ (เฉพาะส่วนที่เป็นสาธารณะ) ให้หน้าลูกค้าในเบราว์เซอร์นี้ จะได้เปลี่ยนทันที
      try { localStorage.setItem('bl-saved', pubText(next)); } catch (e) { try { localStorage.removeItem('bl-saved'); } catch (e2) {} }
      watchLive(next.rev);
      if (window.LIVE) window.LIVE.publish(next.rev, pubText(next)).then(function () {
        if (window.LIVE.problem()) { clearTimeout(hideTimer); setLive('err', 'บันทึกแล้ว แต่ส่งให้หน้าที่ลูกค้าเปิดค้างอยู่ไม่สำเร็จ (Firebase) ดูรายละเอียดในหน้าตั้งค่า · ลูกค้าที่รีเฟรชยังเห็นข้อมูลใหม่'); }
      });
    }, function (err) {
      ui.busy = false; ui.saving = '';
      if (!err.conflict) ui.pending.push({ rev: next.rev, done: done, item: item });
      if (err.conflict) ui.error = 'มีการแก้ไขข้อมูลจากที่อื่นก่อนหน้านี้ กด "โหลดข้อมูลล่าสุด" แล้วบันทึกอีกครั้ง (สิ่งที่พิมพ์ไว้ในฟอร์มยังอยู่)';
      else if (err.hidden) ui.error = 'ยังไม่ได้บันทึก เพราะประกาศที่ซ่อนและราคาที่ปิดไว้ต้องเก็บใน repository ส่วนตัว · ' + err.hidden;
      else if (err.unsure) ui.error = 'เน็ตหลุดระหว่างบันทึก ยังไม่แน่ใจว่าเข้าหรือยัง กด "โหลดข้อมูลล่าสุด" เพื่อตรวจ (สิ่งที่พิมพ์ไว้ในฟอร์มยังอยู่)';
      else if (err.status === 401) { logout(true); ui.loginError = 'Token หมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่ (สิ่งที่พิมพ์ไว้ในฟอร์มยังอยู่)'; }
      else if (err.status === 403 || err.status === 404) ui.error = 'Token นี้ไม่มีสิทธิ์เขียนลง repository ' + CFG.owner + '/' + CFG.repo + ' (ต้องเปิดสิทธิ์ Contents: Read and write)';
      else if (err.status === 422) ui.error = 'บันทึกไม่สำเร็จเพราะ branch ถูกแก้ไขพร้อมกัน ลองกดบันทึกอีกครั้ง';
      else ui.error = 'บันทึกไม่สำเร็จ: ' + err.message;
      render();
    });
  }

  // ---------- login ----------
  function getToken() { try { return sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(t, remember) { try { sessionStorage.setItem(TOKEN_KEY, t); if (remember) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  // keep = Token ใช้ไม่ได้แล้ว แต่เก็บร่างที่พิมพ์ค้างไว้ให้ทำต่อหลังเข้าสู่ระบบใหม่
  function logout(keep) {
    if (window.CRM) window.CRM.reset(keep);
    if (!keep && window.LIVE) window.LIVE.reset();
    if (!keep) { ui.drafts = {}; ui.site = null; ui.pending = []; ui.edit = false; }
    token = ''; try { sessionStorage.removeItem(TOKEN_KEY); localStorage.removeItem(TOKEN_KEY); } catch (e) {} }

  // ---------- หน้าเข้าสู่ระบบ ----------
  var ICON = {
    key: '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="7" cy="12" r="3.6" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9.6 9.4L16.5 2.5M13.5 5.5l2 2M15.5 3.5l1.8 1.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    eye: '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M1.5 10S4.5 4 10 4s8.5 6 8.5 6-3 6-8.5 6-8.5-6-8.5-6z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="10" r="2.6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    eyeOff: '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M3 3l14 14M8.2 4.3A8.6 8.6 0 0110 4c5.5 0 8.5 6 8.5 6a14 14 0 01-2.6 3.3M5.2 6.1A14 14 0 001.5 10s3 6 8.5 6a8 8 0 003.3-.7M8.2 8.3a2.6 2.6 0 003.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    alert: '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10 6v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="14" r="1.1" fill="currentColor"/></svg>',
    plot: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 18L7 5l13 3-2 12z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-dasharray="3 2"/><rect x="5.5" y="3.5" width="3" height="3" fill="currentColor"/><rect x="16.5" y="18.5" width="3" height="3" fill="currentColor"/></svg>',
    tag: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 12V4h8l10 10-8 8z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="7.5" cy="8.5" r="1.6" fill="currentColor"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M13 2L4 14h7l-1 8 9-12h-7z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
    ext: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 3H3v10h10v-3M9 2h5v5M14 2L7 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  var pubLands = [];
  var pub = null; // ชื่อเว็บจากหน้าเว็บจริง (ใช้แสดงในหน้าเข้าสู่ระบบ)

  function loginPage(err) {
    var name = (pub && pub.siteName) || 'Brokers Land', tagline = (pub && pub.tagline) || 'นายหน้าซื้อขายที่ดิน';
    var busy = ui.loginBusy;
    var steps = [
      ['เปิดหน้าสร้าง Token บน GitHub', 'กดปุ่มด้านล่าง แล้วตั้งชื่ออะไรก็ได้ เช่น brokers-land-admin'],
      ['Resource owner เลือก <b>' + esc(CFG.owner) + '</b>', 'ถ้ายังเป็นชื่อบัญชีส่วนตัว Token จะใช้กับเว็บนี้ไม่ได้'],
      ['Repository access เลือก <b>Only select repositories</b>', 'แล้วเลือก <code>' + esc(CFG.repo) + '</code>' + (CFG.crmRepo ? ' และ <code>' + esc(CFG.crmRepo) + '</code> (เก็บข้อมูลลูกค้าและประกาศที่ซ่อน)' : '')],
      ['Permissions เลือก <b>Contents: Read and write</b>', 'จากนั้นกด Generate token แล้วคัดลอกมาวาง']
    ];
    return '<div class="auth">' +
      '<aside class="auth-side"><canvas id="auth-contours" aria-hidden="true"></canvas><div class="auth-side-in">' +
        '<a class="auth-brand" href="./"><span class="auth-logo">' + ICON.plot + '</span><span><b>' + esc(name) + '</b><small>' + esc(tagline) + '</small></span></a>' +
        '<div class="auth-pitch"><span class="auth-eyebrow">ระบบผู้ดูแล</span><h1>จัดการประกาศที่ดิน<br>ได้จากทุกที่</h1>' +
        '<ul class="auth-feats">' +
          '<li><span>' + ICON.plot + '</span><div><b>ลงประกาศพร้อมรูปและพิกัด</b><small>ใส่ขนาดเป็นไร่-งาน-ตร.ว. ระบบคิดราคาต่อตารางวาให้</small></div></li>' +
          '<li><span>' + ICON.tag + '</span><div><b>อัปเดตสถานะในคลิกเดียว</b><small>พร้อมขาย · ติดจอง · ขายแล้ว พร้อมวันที่ขาย</small></div></li>' +
          '<li><span>' + ICON.bolt + '</span><div><b>บันทึกแล้วลูกค้าเห็นเลย</b><small>แค่เปิดหรือรีเฟรชหน้าเว็บ</small></div></li>' +
        '</ul></div>' +
        '<div class="auth-repo">เชื่อมกับ <span class="num">' + esc(CFG.owner + '/' + CFG.repo) + '</span></div>' +
      '</div></aside>' +
      '<main class="auth-main"><form class="auth-card" id="loginform" novalidate>' +
        '<div class="auth-head"><h2>เข้าสู่ระบบ</h2><p>วาง GitHub Token เพื่อแก้ไขข้อมูลบนเว็บ</p></div>' +
        (err ? '<div class="auth-err" role="alert">' + ICON.alert + '<span>' + esc(err) + '</span></div>' : '') +
        '<label class="auth-label" for="tok">GitHub Token' + B.info('รหัสที่อนุญาตให้หน้านี้บันทึกข้อมูลลง GitHub ห้ามส่งให้คนอื่น') + '</label>' +
        '<div class="auth-input' + (err ? ' invalid' : '') + '">' + ICON.key +
          '<input id="tok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…" value="' + esc(ui.loginDraft || '') + '"' + (busy ? ' disabled' : '') + (err ? ' aria-invalid="true"' : '') + '>' +
          '<button type="button" class="auth-eye" data-eye aria-label="แสดง Token" data-tip="แสดง / ซ่อน Token">' + ICON.eye + '</button>' +
        '</div>' +
        '<label class="auth-switch"><input type="checkbox" id="remember"' + (ui.loginRemember ? ' checked' : '') + '><span class="sw" aria-hidden="true"></span>' +
          '<span><b>จำไว้ในเครื่องนี้</b><small>ครั้งหน้าเข้าได้เลย · ใช้เฉพาะเครื่องส่วนตัว</small></span></label>' +
        '<button class="btn auth-submit" type="submit"' + (busy ? ' disabled aria-busy="true"' : '') + '>' + (busy ? '<span class="spin" aria-hidden="true"></span>กำลังตรวจสอบ…' : 'เข้าสู่ระบบ') + '</button>' +
        '<details class="auth-help"' + (ui.helpOpen ? ' open' : '') + '><summary>ยังไม่มี Token? ดูวิธีสร้าง (ทำครั้งเดียว)</summary>' +
          '<ol class="auth-steps">' + steps.map(function (st) { return '<li><b>' + st[0] + '</b><small>' + st[1] + '</small></li>'; }).join('') + '</ol>' +
          '<a class="btn ghost auth-gh" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">สร้าง Token บน GitHub ' + ICON.ext + '</a>' +
        '</details>' +
        '<a class="auth-back" href="./">← กลับหน้าเว็บ</a>' +
      '</form></main></div>';
  }

  function drawAuthContours() {
    var c = document.getElementById('auth-contours'); if (!c) return;
    var w = c.clientWidth, h = c.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = w * dpr; c.height = h * dpr;
    var g = c.getContext('2d'); g.scale(dpr, dpr); g.strokeStyle = 'rgba(255,255,255,.14)';
    var cx = w * 0.85, cy = h * 0.82;
    for (var k = 1; k <= 26; k++) {
      g.beginPath();
      for (var a = 0; a <= Math.PI * 2 + 0.01; a += 0.06) {
        var rr = k * 24 * (1 + 0.16 * Math.sin(a * 3 + k * 0.5) + 0.07 * Math.cos(a * 5 - k * 0.3));
        var x = cx + Math.cos(a) * rr * 1.4, y = cy + Math.sin(a) * rr;
        if (a === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
  }
  window.addEventListener('resize', drawAuthContours);
  fetch('data/site.json?v=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (d) {
    pub = d.settings; pubLands = d.lands || []; if (!STATE && document.getElementById('loginform') && !ui.loginBusy) render();
  }).catch(function () {});


  // ---------- หน้าโหลดหลังเข้าสู่ระบบ: ผังแปลงบนคลื่นเส้นแผนที่ ----------
  var boot = null;
  var REDUCE = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function bootShow() {
    if (boot) return;
    var newest = pubLands.filter(function (l) { return l.published; }).sort(function (a, b) { return b.id - a.id; })[0];
    var label = newest ? B.deedNotation(newest) : '2-1-50';
    var el = document.createElement('div');
    el.className = 'boot play'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite');
    el.innerHTML = '<canvas aria-hidden="true"></canvas>' +
      '<div class="boot-glass"><svg class="boot-plot" viewBox="0 0 200 140" aria-hidden="true">' +
      '<g class="g"><line x1="0" y1="35" x2="200" y2="35"/><line x1="0" y1="70" x2="200" y2="70"/><line x1="0" y1="105" x2="200" y2="105"/><line x1="50" y1="0" x2="50" y2="140"/><line x1="100" y1="0" x2="100" y2="140"/><line x1="150" y1="0" x2="150" y2="140"/></g>' +
      '<polygon class="area" points="30,30 165,18 182,112 40,124"/><polygon class="edge" points="30,30 165,18 182,112 40,124"/>' +
      '<rect class="pin" x="25" y="25" width="10" height="10" rx="1.5"/><rect class="pin" x="160" y="13" width="10" height="10" rx="1.5"/>' +
      '<rect class="pin" x="177" y="107" width="10" height="10" rx="1.5"/><rect class="pin" x="35" y="119" width="10" height="10" rx="1.5"/>' +
      '<text class="t1" x="104" y="74" text-anchor="middle">' + esc(label) + '</text><text class="t2" x="104" y="90" text-anchor="middle">ไร่-งาน-ตร.ว.</text></svg></div>' +
      '<div class="boot-hello">ยินดีต้อนรับกลับ</div>' +
      '<div class="boot-bar" aria-hidden="true"><i></i></div>' +
      '<span class="sr-only">กำลังโหลดข้อมูลประกาศ</span>';
    document.body.appendChild(el);
    boot = { el: el, start: Date.now(), raf: 0 };
    bootProgress(20);
    // เส้นแผนที่กระเพื่อมออกจากตรงกลาง
    var c = el.querySelector('canvas'), g = c.getContext('2d'), t0 = performance.now();
    function size() { var d = Math.min(window.devicePixelRatio || 1, 2); c.width = c.clientWidth * d; c.height = c.clientHeight * d; g.setTransform(d, 0, 0, d, 0, 0); }
    size(); boot.size = size; window.addEventListener('resize', size);
    (function frame(t) {
      if (!boot || boot.el !== el) return;
      var w = c.clientWidth, h = c.clientHeight, cx = w / 2, cy = h * 0.42;
      g.clearRect(0, 0, w, h);
      var phase = REDUCE ? 0 : ((t - t0) / 2400) % 1;
      for (var k = 0; k < 10; k++) {
        var f = (k + phase) / 10, r = 30 + f * Math.max(w, h) * 0.8;
        g.strokeStyle = 'rgba(255,255,255,' + (0.3 * (1 - f)).toFixed(3) + ')';
        g.lineWidth = 1.2; g.beginPath();
        for (var a = 0; a <= Math.PI * 2 + 0.01; a += 0.07) {
          var rr = r * (1 + 0.09 * Math.sin(a * 3 + k) + 0.05 * Math.cos(a * 5 - k));
          var x = cx + Math.cos(a) * rr * 1.1, y = cy + Math.sin(a) * rr * 0.85;
          if (a === 0) g.moveTo(x, y); else g.lineTo(x, y);
        }
        g.stroke();
      }
      if (!REDUCE) boot.raf = requestAnimationFrame(frame);
    })(performance.now());
  }
  function bootProgress(pct) { if (boot) boot.el.querySelector('.boot-bar i').style.width = pct + '%'; }
  // ปิดหน้าโหลด: รอให้อนิเมชันเล่นครบก่อน (ประมาณ 2 วินาที) แล้วค่อยจางหาย
  function bootHide(now) {
    if (!boot) return;
    var b = boot, wait = now ? 0 : Math.max(0, (REDUCE ? 500 : 2200) - (Date.now() - b.start));
    bootProgress(100);
    setTimeout(function () {
      b.el.classList.add('out');
      setTimeout(function () { cancelAnimationFrame(b.raf); window.removeEventListener('resize', b.size); b.el.remove(); if (boot === b) boot = null; }, REDUCE ? 0 : 450);
    }, wait);
  }

  function tryLogin(t, manual) {
    token = t; ui.busy = true; ui.loginBusy = false; ui.loginError = '';
    bootShow();
    return gh('GET', repoPath).then(function (repo) {
      if (!repo.permissions || !repo.permissions.push) { var e = new Error('no push'); e.status = 403; throw e; }
      if (!CFG.branch) CFG.branch = repo.default_branch;
      bootProgress(55);
      return loadData();
    }).then(function () {
      bootProgress(90);
      ui.busy = false; ui.loginDraft = ''; render(); bootHide(false); return true;
    }, function (err) {
      ui.busy = false;
      // ลบ Token ที่จำไว้เฉพาะเมื่อ GitHub บอกว่าใช้ไม่ได้จริง ถ้าแค่เน็ตมีปัญหาให้กดเข้าใหม่ได้เลย
      if (err.status === 401) logout(true);
      else { token = ''; ui.loginDraft = t; if (!manual) { try { ui.loginRemember = !!localStorage.getItem(TOKEN_KEY); } catch (e) {} } }
      ui.loginError = err.status === 401 ? 'Token ไม่ถูกต้องหรือหมดอายุ ลองคัดลอกใหม่ให้ครบ หรือสร้าง Token ใหม่'
        : (err.status === 403 || err.status === 404) ? 'Token นี้ยังไม่มีสิทธิ์แก้ไข ' + CFG.owner + '/' + CFG.repo + ' ตรวจว่าเลือก Resource owner เป็น ' + CFG.owner + ' และเปิด Contents: Read and write แล้ว'
        : 'เชื่อมต่อ GitHub ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองอีกครั้ง';
      render(); bootHide(true);
      var f = document.getElementById('tok'); if (f) f.focus();
      return false;
    });
  }

  // ---------- render ----------
  var ICON_PATH = {
    home: '<rect x="4" y="4" width="7" height="9" rx="1.5"/><rect x="13" y="4" width="7" height="5" rx="1.5"/><rect x="4" y="16" width="7" height="4" rx="1.5"/><rect x="13" y="12" width="7" height="8" rx="1.5"/>',
    land: '<path d="M4 7l6-3 5 2 5-2v13l-5 3-6-3-5 2z"/><path d="M9 4.5V17M15 6v13.5"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.5-4 3-6 6.500-6s6 2 6.500 6M16 4.800a3.500 3.500 0 010 6.400M18.500 14.500c1.700.9 2.700 2.700 3 5.500"/>',
    gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
    reload: '<path d="M20 5v5h-5"/><path d="M19.500 10a8 8 0 10.500 4"/>',
    out: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/>',
    exit: '<path d="M10 4H5a1 1 0 00-1 1v14a1 1 0 001 1h5M15 8l4 4-4 4M19 12H9"/>'
  };
  function svgIcon(k) { return '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + ICON_PATH[k] + '</svg>'; }
  function page(body) {
    var s = S || { siteName: 'Brokers Land', tagline: 'ระบบผู้ดูแล' };
    var nav = '<a class="btn ghost sm" href="./" target="_blank" rel="noopener">ดูหน้าเว็บ</a>' + (token && STATE ? '<button class="btn ghost sm" data-logout>ออกจากระบบ</button>' : '');
    return '<div class="adminbar"><div class="wrap"><span>ระบบผู้ดูแล · บันทึกลง GitHub</span></div></div>' + B.header(s, nav, 'admin.html') + body;
  }

  function render() {
    if (!ui.fresh) capture();
    ui.fresh = false;
    var act = document.activeElement, fid = act && app.contains(act) && /^(INPUT|TEXTAREA)$/.test(act.tagName) ? act.id : '', from = null, to = null;
    if (fid) { try { from = act.selectionStart; to = act.selectionEnd; } catch (e) {} }
    draw();
    // วาดใหม่ระหว่างที่กำลังพิมพ์: คืนเคอร์เซอร์ไปที่ช่องเดิม
    var el = fid && document.getElementById(fid);
    if (el && el !== document.activeElement) { el.focus({ preventScroll: true }); if (from != null) { try { el.setSelectionRange(from, to); } catch (e) {} } }
  }
  function draw() {
    if (token && ui.busy && !STATE && !boot) { app.innerHTML = page('<section class="wrap" style="padding-top:20px">' + B.skTable(5) + '</section>'); return; }
    if (!token || !STATE || ui.loginBusy) { document.body.classList.add('is-auth'); app.innerHTML = loginPage(ui.loginError); drawAuthContours(); return; }
    document.body.classList.remove('is-auth');
    var lv = ui.live || {};
    var tabs = (window.DASH && window.CRM ? [['home', 'ภาพรวม', 'home']] : []).concat([['lands', 'ประกาศที่ดิน', 'land']], window.CRM ? [['crm', 'ลูกค้า', 'users']] : [], [['site', 'ตั้งค่าเว็บไซต์', 'gear']]);
    var cur = tabs.filter(function (t) { return t[0] === ui.tab; })[0] || tabs[0];
    app.innerHTML = '<div class="shell"><aside class="rail"><a class="rail-logo" href="admin.html" aria-label="' + esc(S.siteName) + '">' + B.logo() + '</a><nav aria-label="เมนูหลัก">' +
      tabs.map(function (t) { return '<button data-tab="' + t[0] + '" aria-pressed="' + (t === cur) + '">' + svgIcon(t[2]) + '<span>' + t[1] + '</span></button>'; }).join('') + '</nav></aside>' +
      '<div class="shell-main"><header class="shell-top"><h1>' + cur[1] + '</h1>' +
      '<button class="btn ghost sm" data-reload' + (ui.busy || ui.loading ? ' disabled' : '') + ' aria-label="โหลดข้อมูลล่าสุด" data-tip="ดึงข้อมูลล่าสุดจาก GitHub (ถ้ามีคนแก้จากเครื่องอื่น)">' + svgIcon('reload') + '<span>โหลดข้อมูลล่าสุด</span></button>' +
      '<a class="btn ghost sm" href="./" target="_blank" rel="noopener" aria-label="ดูหน้าเว็บ">' + svgIcon('out') + '<span>ดูหน้าเว็บ</span></a>' +
      '<button class="btn ghost sm" data-logout aria-label="ออกจากระบบ">' + svgIcon('exit') + '<span>ออกจากระบบ</span></button></header><main class="shell-body">' +
      '<div id="live" class="note' + (lv.state === 'err' ? ' err' : '') + '"' + (lv.text ? '' : ' hidden') + '>' + esc(lv.text || '') + '</div>' +
      (ui.error ? '<div class="note err">' + esc(ui.error) + '</div>' : '') +
      (ui.loading ? B.skTable(5) : ui.tab === 'home' ? '<div id="dash"></div>' : ui.tab === 'crm' ? window.CRM.html() : ui.tab === 'site' ? siteForm() : (ui.edit ? landForm() : landTable())) + '</main></div></div>';
    if (ui.edit) updateCalc();
    filterLands();
    if (window.CRM) window.CRM.mount();
    if (ui.tab === 'home' && !ui.loading) { drawDash(); window.CRM.ensure(); }
  }

  function opts(list, cur, all) { return '<option value="">' + all + '</option>' + list.map(function (v) { return '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join(''); }
  function statusOpts(cur) { return Object.keys(B.STATUS).map(function (k) { return '<option data-dot="' + k + '" value="' + k + '"' + (cur === k ? ' selected' : '') + '>' + B.STATUS[k] + '</option>'; }).join(''); }

  function drawDash() { var el = document.getElementById('dash'); if (el && STATE) el.innerHTML = window.DASH.html(STATE.lands, window.CRM.info()); }

  // ค้นหาในตาราง: ทุกคำที่พิมพ์ต้องอยู่ในประกาศ (ซ่อน/แสดงแถวโดยไม่วาดตารางใหม่ เพื่อไม่ให้ช่องค้นหาหลุดโฟกัส)
  function landMatches(l, words) {
    var text = [B.code(l), l.title, l.type, l.deed, l.province, l.district, l.subdistrict, l.address, l.desc, B.STATUS[l.status],
      l.featured ? 'แนะนำ' : '', l.published ? '' : 'ซ่อนอยู่', l.sample ? 'ตัวอย่าง' : ''].join(' ').toLowerCase();
    return words.every(function (w) { return text.indexOf(w) >= 0; });
  }
  function filterLands() {
    var count = document.getElementById('land-count'); if (!count) return;
    var words = ui.q.toLowerCase().split(/\s+/).filter(Boolean), total = STATE.lands.length, shown = 0;
    Array.prototype.forEach.call(app.querySelectorAll('tr[data-land]'), function (tr) {
      var ok = landMatches(findLand(Number(tr.dataset.land)), words);
      tr.hidden = !ok; if (ok) shown++;
    });
    count.textContent = words.length ? 'พบ ' + shown + ' จาก ' + total + ' ประกาศ' : 'ทั้งหมด ' + total + ' ประกาศ';
    document.getElementById('land-none').hidden = !(total && !shown);
  }

  function landTable() {
    var dis = ui.busy ? ' disabled' : '';
    var rows = STATE.lands.slice().sort(function (a, b) { return b.id - a.id; }).map(function (l) {
      return '<tr data-land="' + l.id + '"><td>' + thumb(l) + '</td><td><b>' + esc(l.title) + '</b><br><small class="muted"><span class="num">' + B.code(l) + '</span> · ' + (l.images || []).length + ' รูป' + (l.featured ? ' · แนะนำ' : '') + (l.published ? '' : ' · ซ่อนอยู่') + (l.sample ? ' · ตัวอย่าง' : '') + (dirty(ui.drafts[l.id]) ? ' · <b>มีร่างที่ยังไม่บันทึก</b>' : '') + '</small></td>' +
        '<td>' + esc([l.district, l.province].filter(Boolean).join(', ') || '-') + '</td><td class="num"><span class="has-tip" data-tip="' + esc(B.areaTip(l)) + '">' + esc(B.deedNotation(l)) + '</span></td><td>' + B.priceShort(l.price) + '</td>' +
        '<td><select data-status="' + l.id + '" aria-label="สถานะ" data-tip="เปลี่ยนสถานะแล้วบันทึกทันที"' + dis + '>' + statusOpts(l.status) + '</select>' +
        (l.status === 'sold' && l.soldDate ? '<small class="muted" style="display:block;margin-top:4px">ขายเมื่อ ' + esc(B.fmtDate(l.soldDate)) + '</small>' : '') + '</td>' +
        '<td><div class="acts"><a class="btn ghost sm" href="./#land-' + l.id + '" target="_blank" rel="noopener" data-tip="เปิดหน้าประกาศแบบที่ลูกค้าเห็น · ถ้าเพิ่งบันทึก รอ 2 นาทีก่อนส่งลิงก์ใน LINE รูปตัวอย่างจะได้ขึ้นถูก">ดู</a><button class="btn sm" data-edit="' + l.id + '"' + dis + '>แก้ไข</button><button class="btn danger sm" data-del="' + l.id + '" data-tip="กดสองครั้งเพื่อยืนยันการลบ"' + dis + '>ลบ</button></div></td></tr>';
    }).join('');
    return (ui.busy ? '<div class="note">กำลังบันทึกลง GitHub…</div>' : '') +
      (PRIV && PRIV.err ? '<div class="note">ตอนนี้ซ่อนประกาศหรือซ่อนราคาไม่ได้ และถ้าเคยซ่อนไว้จะไม่เห็นในตารางนี้ · ' + esc(PRIV.err) + '</div>' : '') +
      '<div class="listbar"><input id="land-q" type="search" autocomplete="off" placeholder="ค้นหา ชื่อ รหัส จังหวัด อำเภอ หรือสถานะ" aria-label="ค้นหาประกาศ" value="' + esc(ui.q) + '">' +
      '<span id="land-count" class="muted" role="status"></span><button class="btn" data-edit="new"' + dis + '>+ เพิ่มประกาศที่ดิน' + (dirty(ui.drafts['new']) ? ' (มีร่างค้าง)' : '') + '</button></div>' +
      '<div class="tablewrap"><table class="list"><thead><tr><th></th><th>ประกาศ</th><th>ที่ตั้ง</th><th>ไร่-งาน-ตร.ว.</th><th>ราคา</th><th>สถานะ</th><th></th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="7" class="muted" style="text-align:center;padding:32px">ยังไม่มีประกาศ กด "เพิ่มประกาศที่ดิน" เพื่อเริ่ม</td></tr>') + '<tr id="land-none" hidden><td colspan="7" class="muted" style="text-align:center;padding:32px">ไม่พบประกาศที่ตรงกับคำค้นหา</td></tr></tbody></table></div>' +
      '<p class="muted" style="font-size:.9rem;padding-bottom:40px">ทุกการบันทึกจะเก็บลง GitHub ลูกค้าเปิดหรือรีเฟรชหน้าเว็บก็เห็นข้อมูลใหม่</p>';
  }

  function blankLand() { return { id: null, title: '', type: '', deed: '', province: '', district: '', subdistrict: '', address: '', rai: 0, ngan: 0, wa: 0, price: 0, road: '', utilities: '', desc: '', lat: '', lng: '', status: 'available', featured: false, published: true, images: [], listed: today(), soldDate: '' }; }
  function field(id, label, v, extra) { return '<label for="' + id + '"><span class="lbl">' + label + '</span><input id="' + id + '" value="' + esc(v == null ? '' : v) + '" ' + (extra || '') + '></label>'; }
  function sel(id, label, list, cur) { return '<label for="' + id + '"><span class="lbl">' + label + '</span><select id="' + id + '">' + opts(list, cur, '- เลือก -') + '</select></label>'; }

  function backNote(h, button) { return ui.back && !ui.busy && dirty(h) ? '<div class="note">มีสิ่งที่แก้ไว้แต่ยังไม่บันทึก ระบบเก็บไว้ให้แล้ว' + button + '</div>' : ''; }
  function landForm() {
    var h = ui.drafts[ui.key], d = h.d;
    var imgs = d.images.map(function (img, i) {
      return '<figure><img src="' + esc(imgSrc(img)) + '" alt="">' + (i === 0 ? '<span class="cover">รูปปก</span>' : '') + '<figcaption>' +
        (i ? '<button type="button" class="btn ghost sm" data-cover="' + i + '" data-tip="ใช้รูปนี้เป็นรูปแรกบนการ์ดประกาศ">ตั้งเป็นปก</button>' : '') + '<button type="button" class="btn danger sm" data-rmimg="' + i + '">ลบ</button></figcaption></figure>';
    }).join('');
    var mapPreview = B.hasCoords(d) ? '<iframe class="map" loading="lazy" title="ตัวอย่างแผนที่" src="https://maps.google.com/maps?q=' + n(d.lat).toFixed(6) + ',' + n(d.lng).toFixed(6) + '&z=15&output=embed"></iframe>' : '';
    return backNote(h, ' ถ้าจะทิ้งให้กด "ยกเลิก"') + '<form class="formgrid" id="landform" data-key="' + ui.key + '"' + (ui.saving === String(ui.key) ? ' inert' : '') + '><div class="form">' +
      '<div class="panel"><h2>' + (d.id ? 'แก้ไขประกาศ <span class="num muted">' + B.code(d) + '</span>' : 'เพิ่มประกาศที่ดิน') + '</h2><div class="l-top"><div class="form">' +
      field('l-title', 'ชื่อประกาศ *', d.title, 'required maxlength="200" placeholder="เช่น ที่ดินเปล่าติดถนนใหญ่ ใกล้ตัวเมือง"') +
      sel('l-type', 'ประเภทที่ดิน', B.TYPES, d.type) + sel('l-deed', 'เอกสารสิทธิ์', B.DEEDS, d.deed) + '</div>' +
      '<div class="l-photos"><span class="lbl">รูปภาพ' + (d.images.length ? ' (' + d.images.length + ')' : '') + B.info('รูปแรกคือรูปปก ระบบย่อรูปให้อัตโนมัติ เลือกได้หลายรูปพร้อมกัน') + '</span>' +
      '<div class="imgs' + (imgs ? '' : ' none') + '">' + imgs + '<label class="addimg" for="l-files"><input id="l-files" type="file" accept="image/*" multiple aria-label="เพิ่มรูป"' + (h.wait ? ' disabled' : '') + '><b>' + (h.wait ? 'กำลังเตรียมรูป…' : '+ เพิ่มรูป') + '</b></label></div></div></div></div>' +
      '<div class="panel form"><h2>ขนาดและราคา</h2><div class="cols">' +
      field('l-rai', 'ไร่', d.rai, 'type="number" min="0" step="1" data-calc') +
      field('l-ngan', 'งาน (0–3)' + B.info('1 งาน = 100 ตารางวา · 4 งาน = 1 ไร่') + '', d.ngan, 'type="number" min="0" max="3" step="1" data-calc') +
      field('l-wa', 'ตารางวา (0–99)' + B.info('ใส่เศษที่ไม่ถึง 1 งาน เช่น 50 หรือ 30.5 ถ้าเกิน 100 ให้ปัดขึ้นเป็นงาน') + '', d.wa, 'type="number" min="0" max="99.99" step="0.01" data-calc') + '</div>' +
      field('l-price', 'ราคาขายรวม (บาท)' + B.info('ราคาทั้งแปลง ระบบคำนวณราคาต่อตารางวาและต่อไร่ให้เอง') + '', d.price || '', 'type="number" min="0" step="1" placeholder="เว้นว่าง = สอบถามราคา" data-calc') +
      '<div class="calc" id="calc" aria-live="polite"></div></div>' +
      '<div class="panel form"><h2>ที่ตั้ง</h2><div class="cols">' +
      field('l-province', 'จังหวัด', d.province) + field('l-district', 'อำเภอ/เขต', d.district) + field('l-subdistrict', 'ตำบล/แขวง', d.subdistrict) + '</div>' +
      field('l-address', 'ถนน / ซอย / จุดสังเกต', d.address) +
      '<label for="l-gmaps"><span class="lbl">พิกัดจาก Google Maps' + B.info('ใน Google Maps กดค้างที่ตำแหน่งที่ดินจนมีหมุดขึ้น แล้วคัดลอกตัวเลขพิกัดมาวาง ลิงก์แชร์แบบสั้นจากมือถือใช้ไม่ได้เพราะไม่มีพิกัดอยู่ในลิงก์') + '</span><span class="hint">วางพิกัดแบบ 13.7563, 100.5018 หรือลิงก์แบบเต็มจากช่องที่อยู่ของเบราว์เซอร์</span><input id="l-gmaps" placeholder="วางพิกัดหรือลิงก์ที่นี่"></label><div id="gmaps-msg" class="hint" role="status"></div>' +
      '<div class="cols two">' + field('l-lat', 'ละติจูด', d.lat, 'type="number" step="any"') + field('l-lng', 'ลองจิจูด', d.lng, 'type="number" step="any"') + '</div>' +
      '<div id="mappreview">' + mapPreview + '</div></div>' +
      '<div class="panel form"><h2>รายละเอียดเพิ่มเติม</h2>' +
      field('l-road', 'ทางเข้า-ออก / หน้ากว้าง', d.road, 'placeholder="เช่น ติดถนนลาดยาง หน้ากว้าง 40 ม."') +
      field('l-utilities', 'สาธารณูปโภค', d.utilities, 'placeholder="เช่น ไฟฟ้า, ประปา"') +
      '<label for="l-desc">คำอธิบาย<textarea id="l-desc" rows="6">' + esc(d.desc) + '</textarea></label></div>' +
      '</div><div><div class="panel form contact"><h2>การเผยแพร่</h2>' +
      '<label for="l-status">สถานะ<select id="l-status">' + statusOpts(d.status) + '</select></label>' +
      '<label for="l-listed"><span class="lbl">วันที่ลงประกาศ</span><input type="hidden" id="l-listed" value="' + esc(d.listed || d.updated || '') + '" data-datepicker data-label="วันที่ลงประกาศ"></label>' +
      '<label for="l-soldDate" id="sold-wrap"' + (d.status === 'sold' ? '' : ' hidden') + '><span class="lbl">วันที่ขายได้' + B.info('ใส่อัตโนมัติเป็นวันนี้เมื่อเปลี่ยนสถานะเป็นขายแล้ว แก้ได้') + '</span><input type="hidden" id="l-soldDate" value="' + esc(d.soldDate || '') + '" data-datepicker data-clearable data-label="วันที่ขายได้" data-placeholder="ยังไม่ระบุ"></label>' +
      '<label class="check"><input type="checkbox" id="l-published"' + (d.published ? ' checked' : '') + '> แสดงบนหน้าเว็บ' + B.info('เอาติ๊กออกเพื่อซ่อนประกาศจากลูกค้า ข้อมูลจะย้ายไปเก็บใน repository ส่วนตัว ยกเว้นรูป ซึ่งยังเปิดได้จาก repository ของเว็บ') + '</label>' +
      '<label class="check"><input type="checkbox" id="l-featured"' + (d.featured ? ' checked' : '') + '> ประกาศแนะนำ' + B.info('ขึ้นก่อนประกาศอื่นและมีป้าย แนะนำ บนการ์ด') + '</label>' +
      '<button class="btn" type="submit"' + (ui.busy || h.wait ? ' disabled' : '') + '>' + (ui.busy ? 'กำลังบันทึก…' : h.wait ? 'กำลังเตรียมรูป…' : 'บันทึกและเผยแพร่') + '</button>' +
      '<button class="btn ghost" type="button" data-cancel' + (ui.busy ? ' disabled' : '') + '>ยกเลิก</button></div></div></form>';
  }

  function siteForm() {
    if (!ui.site) ui.site = holder(S);
    var d = ui.site.d;
    return backNote(ui.site, ' <button type="button" class="btn ghost sm" data-discard-site>ทิ้งที่แก้ไว้</button>') + '<form class="formgrid" id="siteform"' + (ui.saving === 'site' ? ' inert' : '') + '><div class="form">' +
      '<div class="panel form"><h2>ข้อมูลเว็บไซต์</h2>' +
      field('s-siteName', 'ชื่อเว็บไซต์ / ชื่อบริษัท', d.siteName, 'required maxlength="80"') + field('s-tagline', 'สโลแกน', d.tagline, 'maxlength="120"') +
      field('s-heroTitle', 'หัวข้อใหญ่หน้าแรก', d.heroTitle, 'maxlength="120"') +
      '<label for="s-heroSub">ข้อความใต้หัวข้อ<textarea id="s-heroSub" rows="3">' + esc(d.heroSub) + '</textarea></label>' +
      '<label for="s-about">เกี่ยวกับเรา (ท้ายเว็บ)<textarea id="s-about" rows="3">' + esc(d.about) + '</textarea></label></div>' +
      '<div class="panel form"><h2>ช่องทางติดต่อ</h2><div class="cols two">' +
      field('s-phone', 'เบอร์โทร', d.phone) + field('s-line', 'LINE ID', d.line, 'placeholder="@yourline"') +
      field('s-email', 'อีเมล', d.email, 'type="email"') + field('s-facebook', 'ลิงก์ Facebook', d.facebook, 'type="url" placeholder="https://facebook.com/..."') + '</div>' +
      field('s-formUrl', 'ลิงก์ฟอร์มสอบถาม (ถ้ามี เช่น Google Form)' + B.info('ลูกค้ากดปุ่ม กรอกฟอร์มสอบถาม แล้วคำตอบจะไปอยู่ใน Google Sheets ของคุณแบบส่วนตัว') + '', d.formUrl, 'type="url" placeholder="https://forms.gle/..."') +
      field('s-address', 'ที่อยู่สำนักงาน', d.address) + '</div></div>' +
      '<div><div class="panel form contact"><h2>การแสดงผล</h2>' +
      '<label class="check"><input type="checkbox" id="s-showPrice"' + (d.showPrice !== false ? ' checked' : '') + '> แสดงราคาบนหน้าเว็บ</label>' +
      '<span class="hint muted" style="font-size:.85rem">ถ้าไม่เลือก ทุกประกาศจะแสดง "สอบถามราคา" และราคาจริงจะเก็บใน repository ส่วนตัว (ระวังราคาที่พิมพ์ไว้ในคำอธิบาย)</span>' +
      '<button class="btn" type="submit"' + (ui.busy ? ' disabled' : '') + '>' + (ui.busy ? 'กำลังบันทึก…' : 'บันทึกการตั้งค่า') + '</button></div></div></form>' + (window.LIVE ? '<div id="livepanel" style="margin-top:20px">' + window.LIVE.html() + '</div>' : '');
  }

  function val(id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; }
  function readSite(s) {
    if (!document.getElementById('siteform')) return;
    ['siteName', 'tagline', 'heroTitle', 'phone', 'line', 'email', 'facebook', 'formUrl', 'address'].forEach(function (k) { s[k] = val('s-' + k).slice(0, 300); });
    s.heroSub = val('s-heroSub').slice(0, 600); s.about = val('s-about').slice(0, 1500);
    s.showPrice = document.getElementById('s-showPrice').checked;
  }
  function readDraft(d) {
    if (!document.getElementById('l-title')) return;
    d.title = val('l-title').slice(0, 200); d.type = val('l-type'); d.deed = val('l-deed');
    d.rai = Math.max(0, Math.floor(n(val('l-rai')))); d.ngan = Math.min(3, Math.max(0, Math.floor(n(val('l-ngan'))))); d.wa = Math.min(99.99, Math.max(0, n(val('l-wa'))));
    d.price = Math.max(0, n(val('l-price')));
    d.province = val('l-province'); d.district = val('l-district'); d.subdistrict = val('l-subdistrict'); d.address = val('l-address');
    var la = val('l-lat'), lo = val('l-lng');
    d.lat = la === '' ? '' : n(la); d.lng = lo === '' ? '' : n(lo);
    d.road = val('l-road'); d.utilities = val('l-utilities');
    d.desc = document.getElementById('l-desc').value.slice(0, 8000);
    d.status = B.STATUS[val('l-status')] ? val('l-status') : 'available';
    d.listed = val('l-listed'); d.soldDate = val('l-soldDate');
    d.soldDate = d.status === 'sold' ? (d.soldDate || today()) : ''; // ไม่ได้ขายแล้ว = ล้างวันที่ขาย
    d.published = document.getElementById('l-published').checked; d.featured = document.getElementById('l-featured').checked;
  }
  function updateCalc() {
    var c = document.getElementById('calc'); if (!c) return;
    var l = { rai: n(val('l-rai')), ngan: n(val('l-ngan')), wa: n(val('l-wa')), price: n(val('l-price')) };
    var w = B.totalWa(l), s = 'รวม ' + fmt(w, 2) + ' ตร.ว. (' + fmt(w * 4, 2) + ' ตร.ม. หรือ ' + fmt(w / 400, 2) + ' ไร่)';
    if (w && l.price) s += ' · เฉลี่ย ' + fmt(l.price / w) + ' บ./ตร.ว. · ' + fmt(l.price / w * 400) + ' บ./ไร่';
    c.textContent = s;
  }

  function shrink(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var max = 1600, s = Math.min(1, max / Math.max(img.width, img.height));
        var cv = document.createElement('canvas'); cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        URL.revokeObjectURL(url);
        var name = 'uploads/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.jpg';
        resolve({ path: name, data: cv.toDataURL('image/jpeg', 0.8) });
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('อ่านรูปไม่ได้')); };
      img.src = url;
    });
  }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  // อ่านพิกัดจากข้อความที่วาง: ตำแหน่งหมุดก่อน แล้วค่อยใช้กลางจอ (@) เป็นทางสุดท้าย
  function parseMap(text) {
    var v = text; try { v = decodeURIComponent(text); } catch (e) {}
    var N = '(-?\\d{1,3}\\.\\d+)', isUrl = /^\s*https?:|google\.|goo\.gl/i.test(v);
    var pin = new RegExp('!3d' + N + '!4d' + N).exec(v) || new RegExp('[?&](?:q|query|ll|destination)=(?:loc:)?' + N + ',[\\s+]*' + N).exec(v) ||
      new RegExp('/(?:place|search|dir/[^/]*)/' + N + ',[\\s+]*' + N).exec(v) || (!isUrl && new RegExp(N + '\\s*,\\s*' + N).exec(v));
    var m = pin || new RegExp('@' + N + ',' + N).exec(v);
    if (m && Math.abs(m[1]) <= 90 && Math.abs(m[2]) <= 180) return { lat: m[1], lng: m[2], msg: pin ? '✓ ได้พิกัดแล้ว ตรวจหมุดในแผนที่ด้านล่างอีกครั้ง' : 'ลิงก์นี้ไม่มีตำแหน่งหมุด ระบบใช้จุดกลางจอแทน ตรวจแผนที่ด้านล่างก่อนบันทึก' };
    if (/goo\.gl/i.test(v)) return { msg: 'ลิงก์แชร์แบบสั้นไม่มีพิกัดอยู่ข้างใน ให้กดค้างที่หมุดใน Google Maps แล้วคัดลอกตัวเลขพิกัดมาวาง หรือเปิดลิงก์นี้ในคอมแล้วคัดลอกที่อยู่เว็บแบบเต็ม' };
    return { msg: isUrl ? 'ไม่พบพิกัดในลิงก์นี้ ให้กดค้างที่หมุดใน Google Maps แล้วคัดลอกตัวเลขพิกัดมาวาง' : '' };
  }
  function cloneState() { return JSON.parse(JSON.stringify(STATE)); }
  function findLand(id) { for (var i = 0; i < STATE.lands.length; i++) if (STATE.lands[i].id === id) return STATE.lands[i]; return null; }

  // ---------- events ----------
  app.addEventListener('submit', function (e) {
    e.preventDefault();
    var id = e.target.id;
    if (id === 'loginform') {
      var t = val('tok'), remember = document.getElementById('remember').checked;
      ui.loginDraft = t; ui.loginRemember = remember;
      var hd = document.querySelector('.auth-help'); ui.helpOpen = !!(hd && hd.open);
      if (!t) { ui.loginError = 'กรุณาวาง GitHub Token ก่อนกดเข้าสู่ระบบ'; render(); document.getElementById('tok').focus(); return; }
      if (!/^(github_pat_|ghp_|gho_|ghu_)[A-Za-z0-9_]{20,}$/.test(t)) { ui.loginError = 'รูปแบบ Token ไม่ถูกต้อง Token ของ GitHub ขึ้นต้นด้วย github_pat_ ลองคัดลอกใหม่ให้ครบ'; render(); document.getElementById('tok').focus(); return; }
      tryLogin(t, true).then(function (ok) { if (ok) setToken(t, remember); });
    } else if (id === 'landform') {
      capture();
      var key = e.target.dataset.key, d = ui.drafts[key].d;
      if (ui.busy || ui.drafts[key].wait) return;
      if (!d.title) { ui.error = 'กรุณากรอกชื่อประกาศ'; render(); return; }
      if (d.id && !findLand(d.id)) { ui.error = 'ประกาศนี้ถูกลบไปแล้วจากที่อื่น จึงบันทึกไม่ได้ ถ้ายังต้องการให้คัดลอกข้อความไปเพิ่มเป็นประกาศใหม่'; render(); return; }
      var next = cloneState(), item = clone(d), snap = norm(d);
      item.updated = today(); delete item.sample;
      var isNew = !item.id;
      if (isNew) { item.id = next.nextId++; next.lands.push(item); }
      else next.lands = next.lands.map(function (x) { return x.id === item.id ? item : x; });
      save(next, 'บันทึกประกาศแล้ว', (isNew ? 'Add listing ' : 'Update listing ') + B.code(item), key, function () {
        var h = ui.drafts[key]; if (!h) return;
        delete ui.drafts[key];
        if (norm(h.d) === snap) { if (String(ui.key) === key) ui.edit = false; return; }
        // แก้เพิ่มหลังกดบันทึก (กรณีเน็ตหลุด): เก็บไว้เป็นร่างของประกาศที่บันทึกแล้ว
        h.d.id = item.id; h.base = clone(item);
        h.d.images = h.d.images.map(function (i) { return i && i.path && item.images.indexOf(i.path) >= 0 ? i.path : i; });
        ui.drafts[item.id] = h; if (String(ui.key) === key) ui.key = item.id;
      }, item.id);
    } else if (id === 'liveform') { window.LIVE.connect(val('fb-email'), document.getElementById('fb-pass').value);
    } else if (id === 'siteform') {
      var next2 = cloneState(), s = next2.settings;
      if (ui.busy) return;
      capture(); Object.assign(s, clone(ui.site.d));
      if (!B.safeHttps(s.facebook)) s.facebook = '';
      if (!B.safeHttps(s.formUrl)) s.formUrl = '';
      if (!s.siteName) s.siteName = 'Brokers Land';
      var snap2 = norm(ui.site.d);
      save(next2, 'บันทึกการตั้งค่าแล้ว', 'Update site settings', 'site', function () { if (ui.site && norm(ui.site.d) === snap2) ui.site = null; });
    }
  });

  app.addEventListener('change', function (e) {
    var t = e.target;
    if (t.dataset.status) {
      var next = cloneState(), lid = Number(t.dataset.status);
      next.lands.forEach(function (l) { if (l.id === lid) { l.status = t.value; l.updated = today(); l.soldDate = t.value === 'sold' ? (l.soldDate || today()) : ''; } });
      save(next, 'เปลี่ยนสถานะแล้ว', 'Set ' + B.code({ id: lid }) + ' status to ' + t.value);
    } else if (t.id === 'l-files' && t.files && t.files.length) {
      // ผูกรูปกับร่างที่เลือกรูปไว้ แม้จะสลับไปหน้าอื่นระหว่างย่อรูป
      var h = ui.drafts[ui.key], bad = 0;
      var files = Array.prototype.slice.call(t.files).filter(function (f) { return /^image\//.test(f.type); });
      h.wait++; ui.error = ''; render();
      Promise.all(files.map(function (f) { return shrink(f).catch(function () { bad++; return null; }); })).then(function (list) {
        capture(); h.wait--; h.d.images = h.d.images.concat(list.filter(Boolean));
        if (bad) ui.error = 'มีรูปที่อ่านไม่ได้ ' + bad + ' รูป ลองใช้ไฟล์ JPG หรือ PNG';
        render();
      });
    } else if (t.id === 'l-status') {
      var sw = document.getElementById('sold-wrap'), sd = document.getElementById('l-soldDate');
      if (sw) sw.hidden = t.value !== 'sold';
      if (t.value === 'sold' && sd && !sd.value) { sd.value = today(); window.UI.syncDate(sd); }
    } else if (t.id === 'l-lat' || t.id === 'l-lng') {
      capture(); var mp = document.getElementById('mappreview'); if (mp) { var d = ui.drafts[ui.key].d; mp.innerHTML = B.hasCoords(d) ? '<iframe class="map" loading="lazy" title="ตัวอย่างแผนที่" src="https://maps.google.com/maps?q=' + n(d.lat).toFixed(6) + ',' + n(d.lng).toFixed(6) + '&z=15&output=embed"></iframe>' : ''; }
    }
  });

  app.addEventListener('input', function (e) {
    if (e.target.id === 'land-q') { ui.q = e.target.value; filterLands(); return; }
    if (e.target.hasAttribute('data-calc')) updateCalc();
    if (e.target.id === 'l-gmaps') {
      var m = parseMap(e.target.value);
      document.getElementById('gmaps-msg').textContent = m.msg;
      if (m.lat) {
        document.getElementById('l-lat').value = Number(m.lat).toFixed(6); document.getElementById('l-lng').value = Number(m.lng).toFixed(6);
        document.getElementById('l-lat').dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
  });

  app.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b || b.disabled) return;
    if (b.hasAttribute('data-eye')) {
      var inp = document.getElementById('tok'), show = inp.type === 'password';
      inp.type = show ? 'text' : 'password';
      b.innerHTML = show ? ICON.eyeOff : ICON.eye; b.setAttribute('aria-label', show ? 'ซ่อน Token' : 'แสดง Token'); inp.focus(); return;
    }
    if (b.hasAttribute('data-logout')) {
      if (!b.classList.contains('armed') && anyDirty()) { b.classList.add('armed'); B.toast('มีข้อมูลที่ยังไม่บันทึก กดออกจากระบบอีกครั้งถ้าจะทิ้ง'); setTimeout(function () { b.classList.remove('armed'); }, 4000); return; }
      logout(); STATE = null; ui.loginError = ''; render(); return; }
    if (b.hasAttribute('data-reload') && ui.tab === 'crm') { window.CRM.reload(); return; }
    if (b.hasAttribute('data-reload') && ui.tab === 'home') window.CRM.reload();
    if (b.hasAttribute('data-reload')) { ui.error = ''; ui.loading = true; ui.back = true; render(); loadData().then(function () { ui.loading = false; render(); B.toast('โหลดข้อมูลล่าสุดแล้ว'); }, function (er) { ui.loading = false; ui.error = 'โหลดข้อมูลไม่สำเร็จ: ' + er.message; render(); }); return; }
    if (b.dataset.dash) {
      var k = b.dataset.dash, did = b.dataset.id;
      if (k === 'cust') window.CRM.show(Number(did));
      if (k === 'land') window.CRM.filter(did, '');
      if (k === 'status') window.CRM.filter('', did);
      ui.tab = k === 'tab' ? b.dataset.to : 'crm'; ui.edit = false; ui.error = ''; render(); window.scrollTo(0, 0); return;
    }
    if (b.dataset.tab) {
      // กลับมาแท็บเดิมจะเจอฟอร์มที่ทำค้างไว้ กดแท็บประกาศซ้ำเพื่อกลับไปตาราง
      if (ui.tab === 'lands' && b.dataset.tab === 'lands') ui.edit = false;
      ui.tab = b.dataset.tab; ui.back = true; ui.error = ''; render(); return;
    }
    if (b.hasAttribute('data-discard-site')) { ui.site = null; render(); return; }
    if (b.dataset.edit) {
      var ek = b.dataset.edit, src = ek === 'new' ? blankLand() : findLand(Number(ek)); if (!src) return;
      capture();
      ui.back = dirty(ui.drafts[ek]);
      if (!ui.back) { ui.drafts[ek] = holder(src); ui.drafts[ek].d.images = ui.drafts[ek].d.images || []; }
      ui.edit = true; ui.key = ek; ui.error = ''; ui.tab = 'lands';
      if (b.dataset.edit === 'new') ui.q = ''; // ให้เห็นประกาศใหม่ในตารางหลังบันทึก
      render(); window.scrollTo(0, 0); return;
    }
    if (b.hasAttribute('data-cancel')) { delete ui.drafts[ui.key]; ui.edit = false; ui.error = ''; render(); return; }
    if (b.dataset.del) {
      if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'ยืนยันลบ'; setTimeout(function () { if (b.isConnected) { b.classList.remove('armed'); b.textContent = 'ลบ'; } }, 4000); return; }
      var id = Number(b.dataset.del), next = cloneState();
      next.lands = next.lands.filter(function (l) { return l.id !== id; });
      save(next, 'ลบประกาศแล้ว', 'Delete listing ' + B.code({ id: id }), '', function () { delete ui.drafts[id]; if (String(ui.key) === String(id)) ui.edit = false; }); return;
    }
    if (b.dataset.cover) { var ci = ui.drafts[ui.key].d.images; ci.unshift(ci.splice(Number(b.dataset.cover), 1)[0]); render(); return; }
    if (b.dataset.rmimg) { ui.drafts[ui.key].d.images.splice(Number(b.dataset.rmimg), 1); render(); return; }
  });

  // เตือนก่อนปิดหรือรีเฟรชหน้า ถ้ายังมีสิ่งที่ไม่ได้บันทึก
  window.addEventListener('beforeunload', function (e) { if (ui.busy || anyDirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- start ----------
  if (window.CRM) window.CRM.init(app, { gh: gh, lands: function () { return STATE ? STATE.lands : []; }, changed: drawDash });
  token = getToken();
  render();
  if (token) tryLogin(token);
})();
