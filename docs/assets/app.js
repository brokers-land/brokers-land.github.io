/* หน้าเว็บสำหรับผู้เข้าชม */
(function () {
  'use strict';
  var B = window.BL, esc = B.esc, n = B.n, fmt = B.fmt;
  var app = document.getElementById('app');
  // หน้าแรกและหน้า land/<รหัส>.html ใช้โค้ดชุดเดียวกัน ให้ลิงก์และไฟล์ทุกอย่างอ้างจากหน้าแรกเสมอ
  var ROOT = new URL('../', document.currentScript.src).href;
  if (!document.querySelector('base')) { var baseEl = document.createElement('base'); baseEl.href = ROOT; document.head.appendChild(baseEl); }
  var STATE = null, S = null;
  var ui = { q: '', province: '', type: '', status: '', minP: '', maxP: '', minR: '', maxR: '', sort: 'new', open: false };
  var FILTERS = ['status', 'minP', 'maxP', 'minR', 'maxR'];

  function visible() { return STATE.lands.filter(function (l) { return l.published; }); }
  function provinces() { var s = {}; visible().forEach(function (l) { if (l.province) s[l.province] = 1; }); return Object.keys(s).sort(function (a, b) { return a.localeCompare(b, 'th'); }); }
  function opts(list, cur, all) { return '<option value="">' + all + '</option>' + list.map(function (v) { return '<option' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join(''); }

  function filtered() {
    var q = ui.q.trim().toLowerCase();
    var list = visible().filter(function (l) {
      if (q && [l.title, l.province, l.district, l.subdistrict, l.address, l.desc, l.type].join(' ').toLowerCase().indexOf(q) < 0) return false;
      if (ui.province && l.province !== ui.province) return false;
      if (ui.type && l.type !== ui.type) return false;
      if (ui.status && l.status !== ui.status) return false;
      if (n(ui.minP) && n(l.price) < n(ui.minP) * 1e6) return false;
      if (n(ui.maxP) && n(l.price) > n(ui.maxP) * 1e6) return false;
      if (n(ui.minR) && B.totalWa(l) < n(ui.minR) * 400) return false;
      if (n(ui.maxR) && B.totalWa(l) > n(ui.maxR) * 400) return false;
      return true;
    });
    var order = { available: 0, reserved: 1, sold: 2 };
    var sorts = {
      'new': function (a, b) { return (b.featured - a.featured) || (order[a.status] - order[b.status]) || (b.id - a.id); },
      'p-asc': function (a, b) { return (n(a.price) || Infinity) - (n(b.price) || Infinity); },
      'p-desc': function (a, b) { return n(b.price) - n(a.price); },
      'a-desc': function (a, b) { return B.totalWa(b) - B.totalWa(a); },
      'a-asc': function (a, b) { return B.totalWa(a) - B.totalWa(b); }
    };
    var by = sorts[ui.sort] || sorts['new'];
    // แปลงที่ขายแล้วอยู่ท้ายสุดเสมอ ไม่ว่าเรียงแบบไหน
    return list.sort(function (a, b) { return ((a.status === 'sold') - (b.status === 'sold')) || by(a, b); });
  }

  function route() {
    // #land-<รหัส> คือลิงก์แบบเก่าที่อาจส่งให้ลูกค้าไปแล้ว
    var m = /\/land\/(\d+)(?:\.html)?$/.exec(location.pathname) || /^#land-(\d+)$/.exec(location.hash);
    return m ? { view: 'land', id: Number(m[1]) } : { view: 'home' };
  }

  function render() {
    var r = route();
    if (r.view === 'land' && !findLand(r.id) && booting) return; // ประกาศอาจเพิ่งลง รออีกทางหนึ่งตอบก่อน
    // ลิงก์แบบเก่า: เปลี่ยนเป็นลิงก์ใหม่ คัดลอกจากแถบที่อยู่ไปแชร์แล้วจะขึ้นรูปของแปลง
    if (r.view === 'land' && location.hash && findLand(r.id)) history.replaceState(null, '', ROOT + 'land/' + r.id + '.html');
    document.title = (r.view === 'land' && findLand(r.id) ? findLand(r.id).title + ' | ' : '') + S.siteName;
    app.innerHTML = page(r);
    if (r.view === 'home') drawContours();
  }
  function page(r) {
    var nav = '<a class="btn ghost sm" href="#">ประกาศทั้งหมด</a>' + (S.phone ? '<a class="btn sm num" href="tel:' + esc(String(S.phone).replace(/[^0-9+]/g, '')) + '" data-tip="กดเพื่อโทรหาเรา">โทร ' + esc(S.phone) + '</a>' : '');
    return B.header(S, nav) + (r.view === 'land' ? landPage(r.id) : homePage()) + B.footer(S) + callBar();
  }

  function telHref() { return 'tel:' + esc(String(S.phone).replace(/[^0-9+]/g, '')); }
  // บัญชีร้าน (@ชื่อ) ใช้ชื่อตรง ๆ ส่วน LINE ID ส่วนตัวต้องมี ~ นำหน้า
  function lineHref() { var id = String(S.line).trim(); return 'https://line.me/R/ti/p/' + (id.charAt(0) === '@' ? '' : '~') + encodeURIComponent(id); }
  function callBar() {
    if (!S.phone && !S.line) return '';
    return '<div class="callbar">' + (S.phone ? '<a class="btn" href="' + telHref() + '">โทรหาเรา</a>' : '') + (S.line ? '<a class="btn ghost" target="_blank" rel="noopener" href="' + lineHref() + '">ทัก LINE</a>' : '') + '</div>';
  }

  function findLand(id) { for (var i = 0; i < STATE.lands.length; i++) if (STATE.lands[i].id === id && STATE.lands[i].published) return STATE.lands[i]; return null; }

  function homePage() {
    var all = visible(), avail = all.filter(function (l) { return l.status === 'available'; }).length;
    return '<section class="hero"><canvas id="contours" aria-hidden="true"></canvas><div class="wrap">' +
      '<h1>' + esc(S.heroTitle) + '</h1><p>' + esc(S.heroSub) + '</p>' +
      '<form class="search" id="search" role="search">' +
      '<input id="f-q" type="search" placeholder="ค้นหา เช่น ติดถนน, อำเภอ, ตำบล" value="' + esc(ui.q) + '" aria-label="คำค้นหา">' +
      '<select id="f-province" aria-label="จังหวัด">' + opts(provinces(), ui.province, 'ทุกจังหวัด') + '</select>' +
      '<select id="f-type" aria-label="ประเภทที่ดิน">' + opts(B.TYPES, ui.type, 'ทุกประเภท') + '</select>' +
      '<button class="btn" type="submit">ค้นหาที่ดิน</button></form>' +
      '<div class="stats"><div><b class="num">' + all.length + '</b><span>ประกาศทั้งหมด</span></div><div><b class="num">' + avail + '</b><span>พร้อมขาย</span></div><div><b class="num">' + provinces().length + '</b><span>จังหวัด</span></div></div>' +
      '</div></section><section class="wrap" id="results">' + resultsHtml() + '</section>';
  }

  function resultsHtml() {
    var list = filtered(), on = FILTERS.filter(function (k) { return ui[k]; }).length;
    var bar = '<div class="bar"><button type="button" class="btn ghost sm f-toggle" data-filters aria-controls="f-more" aria-expanded="' + ui.open + '">ตัวกรอง' + (on ? ' (' + on + ')' : '') + '</button><div class="f-more' + (ui.open ? ' open' : '') + '" id="f-more">' +
      '<label>สถานะ <select id="f-status"><option value="">ทั้งหมด</option>' + Object.keys(B.STATUS).map(function (k) { return '<option data-dot="' + k + '" value="' + k + '"' + (ui.status === k ? ' selected' : '') + '>' + B.STATUS[k] + '</option>'; }).join('') + '</select></label>' +
      (S.showPrice === false ? '' : '<label>ราคา (ล้าน) <input id="f-minP" type="number" min="0" step="0.1" placeholder="ต่ำสุด" value="' + esc(ui.minP) + '"> – <input id="f-maxP" type="number" min="0" step="0.1" placeholder="สูงสุด" value="' + esc(ui.maxP) + '"></label>') +
      '<label>ขนาด (ไร่) <input id="f-minR" type="number" min="0" step="0.25" placeholder="ต่ำสุด" value="' + esc(ui.minR) + '"> – <input id="f-maxR" type="number" min="0" step="0.25" placeholder="สูงสุด" value="' + esc(ui.maxR) + '"></label>' +
      '<button type="button" class="btn ghost sm" data-clear-filters' + (on ? '' : ' hidden') + '>ล้างตัวกรอง</button></div>' +
      '<label class="f-sort"><span class="f-lbl">เรียง</span> <select id="f-sort" aria-label="เรียงลำดับ">' + [['new', 'แนะนำ/ล่าสุด'], ['p-asc', 'ราคาต่ำ → สูง'], ['p-desc', 'ราคาสูง → ต่ำ'], ['a-desc', 'ขนาดใหญ่ → เล็ก'], ['a-asc', 'ขนาดเล็ก → ใหญ่']].filter(function (o) { return S.showPrice !== false || o[0].charAt(0) !== 'p'; }).map(function (o) { return '<option value="' + o[0] + '"' + (ui.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<span class="count">พบ <span class="num">' + list.length + '</span> ประกาศ</span></div>';
    return bar + '<div class="grid">' + cardsHtml(list) + '</div>';
  }
  function cardsHtml(list) { return list.length ? list.map(function (l) { return B.card(l, S); }).join('') : '<div class="empty">ไม่พบที่ดินตามเงื่อนไขที่ค้นหา</div>'; }

  function contactRow(label, value) {
    return '<div class="row"><div><small>' + label + '</small><b>' + esc(value) + '</b></div><button class="btn ghost sm" data-copy="' + esc(value) + '" data-tip="คัดลอก' + esc(label) + 'ไปวางในแอปอื่น">คัดลอก</button></div>';
  }

  function landPage(id) {
    var l = findLand(id);
    if (!l) return '<section class="wrap"><div class="empty" style="margin-block:40px">ไม่พบประกาศนี้ <a href="#">กลับหน้าแรก</a></div></section>';
    var imgs = (l.images || []).map(B.imgSrc).filter(Boolean);
    var pw = B.perWa(l), w = B.totalWa(l), show = S.showPrice !== false;
    var gal = '<div class="gal-main" id="gal-main">' + (imgs.length ? '<img src="' + esc(imgs[0]) + '" alt="' + esc(l.title) + '">' : B.noPhoto()) + '</div>';
    if (imgs.length > 1) gal += '<div class="gal-thumbs">' + imgs.map(function (s, i) { return '<button type="button" data-gal="' + esc(s) + '" aria-current="' + (i === 0) + '" aria-label="รูปที่ ' + (i + 1) + '"><img src="' + esc(s) + '" alt="" loading="lazy"></button>'; }).join('') + '</div>';
    var listed = l.listed || l.updated;
    var rows = [['รหัสประกาศ', B.code(l)], ['ประเภทที่ดิน', l.type], ['เอกสารสิทธิ์', l.deed, B.DEED_TIP[l.deed]], ['จังหวัด', l.province], ['อำเภอ/เขต', l.district], ['ตำบล/แขวง', l.subdistrict], ['ที่ตั้ง/ถนน', l.address], ['ทางเข้า-ออก', l.road], ['สาธารณูปโภค', l.utilities], ['ลงประกาศเมื่อ', listed ? B.fmtDate(listed, true) : '']]
      .filter(function (r, i) { return i < 6 || r[1]; })
      .map(function (r) { return '<tr><th>' + r[0] + '</th><td>' + esc(r[1] || '-') + (r[2] ? B.info(r[2]) : '') + '</td></tr>'; }).join('');
    var map = '';
    if (B.hasCoords(l)) {
      var ll = n(l.lat).toFixed(6) + ',' + n(l.lng).toFixed(6);
      map = '<div class="panel"><h2>แผนที่ตั้ง</h2><iframe class="map" loading="lazy" title="แผนที่" src="https://maps.google.com/maps?q=' + ll + '&z=15&output=embed"></iframe>' +
        '<a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + ll + '">เปิดใน Google Maps</a></div>';
    }
    var contact = '<aside class="panel contact"><h2>สนใจที่ดินแปลงนี้</h2><p class="muted" style="margin:0 0 4px">แจ้งรหัส <b class="num">' + B.code(l) + '</b> เมื่อติดต่อ</p>' +
      (S.phone ? contactRow('โทรศัพท์', S.phone) : '') + (S.line ? contactRow('LINE', S.line) : '') + (S.email ? contactRow('อีเมล', S.email) : '') +
      (S.phone ? '<a class="btn block" href="tel:' + esc(String(S.phone).replace(/[^0-9+]/g, '')) + '">โทรหาเรา</a>' : '') +
      (S.line ? '<a class="btn ghost block" target="_blank" rel="noopener" href="' + lineHref() + '">เพิ่มเพื่อนทาง LINE</a>' : '') +
      (B.safeHttps(S.facebook) ? '<a class="btn ghost block" target="_blank" rel="noopener" href="' + esc(S.facebook) + '">ทักทาง Facebook</a>' : '') +
      (B.safeHttps(S.formUrl) ? '<a class="btn ghost block" target="_blank" rel="noopener" href="' + esc(S.formUrl) + '">กรอกฟอร์มสอบถาม</a>' : '') +
      '</aside>';
    var related = visible().filter(function (x) { return x.id !== l.id && x.province === l.province && x.status !== 'sold'; }).slice(0, 3);
    return '<section class="wrap"><nav class="crumbs"><a href="#">ประกาศทั้งหมด</a>' + (l.province ? ' / ' + esc(l.province) : '') + ' / <span class="num">' + B.code(l) + '</span></nav>' +
      '<div class="dhead"><div><span class="chip static ' + esc(l.status) + '" data-tip="' + esc(B.STATUS_TIP[l.status] || '') + '">' + (B.STATUS[l.status] || '') + '</span>' + (l.sample ? ' <span class="muted">· ประกาศตัวอย่าง</span>' : '') +
      '<h1>' + esc(l.title) + '</h1><div class="muted">' + esc(B.locText(l) || '-') + (l.address ? ' · ' + esc(l.address) : '') + '</div></div>' +
      '<div class="dprice">' + (show ? '<b>' + (n(l.price) ? fmt(l.price) + ' บาท' : 'สอบถามราคา') + '</b>' + (pw ? '<small class="num has-tip" data-tip="' + esc(B.perWaTip(l)) + '">' + fmt(pw) + ' บ./ตร.ว. · ' + fmt(pw * 400) + ' บ./ไร่</small>' : '') : '<b>สอบถามราคา</b>') + '</div></div>' +
      '<div class="dgrid"><div>' + gal +
      '<div class="panel" style="margin-top:20px"><h2>ขนาดที่ดิน' + B.info('1 ไร่ = 4 งาน = 400 ตารางวา · 1 งาน = 100 ตารางวา · 1 ตารางวา = 4 ตารางเมตร') + '</h2><div class="area">' +
      '<div data-tip="1 ไร่ = 400 ตร.ว. = 1,600 ตร.ม."><b>' + fmt(l.rai) + '</b><span>ไร่</span></div><div data-tip="1 งาน = 100 ตร.ว. = 400 ตร.ม."><b>' + fmt(l.ngan) + '</b><span>งาน</span></div><div data-tip="1 ตารางวา = 4 ตร.ม. (2 × 2 เมตร)"><b>' + fmt(l.wa, 2) + '</b><span>ตารางวา</span></div>' +
      '<div data-tip="' + esc(B.areaTip(l)) + '"><b>' + fmt(w, 2) + '</b><span>ตร.ว. รวม · ' + fmt(w * 4, 2) + ' ตร.ม.</span></div></div><table class="spec">' + rows + '</table></div>' +
      (l.desc ? '<div class="panel"><h2>รายละเอียด</h2><div class="desc">' + esc(l.desc) + '</div></div>' : '') + map +
      '</div>' + contact + '</div>' +
      (related.length ? '<h2 style="margin-bottom:14px">ที่ดินอื่นใน' + esc(l.province) + '</h2><div class="grid">' + related.map(function (x) { return B.card(x, S); }).join('') + '</div>' : '') +
      '</section>';
  }

  function drawContours() {
    var c = document.getElementById('contours'); if (!c) return;
    var w = c.clientWidth, h = c.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = w * dpr; c.height = h * dpr;
    var g = c.getContext('2d'); g.scale(dpr, dpr);
    g.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--contour') || 'rgba(255,255,255,.13)';
    var cx = w * 0.82, cy = h * 0.35;
    for (var k = 1; k <= 22; k++) {
      g.beginPath();
      for (var a = 0; a <= Math.PI * 2 + 0.01; a += 0.06) {
        var rr = k * 26 * (1 + 0.18 * Math.sin(a * 3 + k * 0.4) + 0.08 * Math.cos(a * 5 - k * 0.3));
        var x = cx + Math.cos(a) * rr * 1.5, y = cy + Math.sin(a) * rr;
        if (a === 0) g.moveTo(x, y); else g.lineTo(x, y);
      }
      g.stroke();
    }
  }

  function val(id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; }
  // วาดใหม่เฉพาะการ์ดและตัวเลข ไม่แตะช่องกรอง ช่องที่กำลังพิมพ์จึงไม่หลุด
  // ถ้ากำลังกดเมาส์/นิ้วค้างอยู่ รอให้คลิกจบก่อน ไม่งั้นการ์ดที่กำลังกดจะถูกเปลี่ยนใต้เมาส์
  var pressed = false, waiting = false;
  function refreshResults() {
    if (pressed) { waiting = true; return; }
    var r = document.getElementById('results'); if (!r) return;
    var list = filtered(), on = FILTERS.filter(function (k) { return ui[k]; }).length;
    r.querySelector('.grid').innerHTML = cardsHtml(list);
    r.querySelector('.count .num').textContent = list.length;
    r.querySelector('[data-filters]').textContent = 'ตัวกรอง' + (on ? ' (' + on + ')' : '');
    r.querySelector('[data-clear-filters]').hidden = !on;
  }
  function released() { setTimeout(function () { pressed = false; if (waiting) { waiting = false; refreshResults(); } }, 0); }
  document.addEventListener('pointerdown', function () { pressed = true; }, true);
  document.addEventListener('pointerup', released, true);
  document.addEventListener('pointercancel', released, true);

  app.addEventListener('submit', function (e) {
    if (e.target.id !== 'search') return;
    e.preventDefault();
    ui.q = val('f-q'); ui.province = val('f-province'); ui.type = val('f-type');
    refreshResults(); document.getElementById('results').scrollIntoView({ behavior: 'smooth' });
  });
  app.addEventListener('change', function (e) {
    var map = { 'f-status': 'status', 'f-minP': 'minP', 'f-maxP': 'maxP', 'f-minR': 'minR', 'f-maxR': 'maxR', 'f-sort': 'sort', 'f-province': 'province', 'f-type': 'type' };
    if (map[e.target.id]) { ui[map[e.target.id]] = e.target.value; refreshResults(); }
  });
  app.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    if (b.hasAttribute('data-filters')) { ui.open = !ui.open; b.setAttribute('aria-expanded', String(ui.open)); document.getElementById('f-more').classList.toggle('open', ui.open); return; }
    if (b.hasAttribute('data-clear-filters')) {
      FILTERS.forEach(function (k) { ui[k] = ''; var el = document.getElementById('f-' + k); if (!el) return; el.value = ''; if (el.tagName === 'SELECT' && window.UI) window.UI.syncSelect(el); });
      refreshResults(); return;
    }
    if (b.dataset.gal) {
      var gm = document.getElementById('gal-main'); gm.innerHTML = '<img src="' + esc(b.dataset.gal) + '" alt="">'; window.UI && window.UI.enhance(gm);
      Array.prototype.forEach.call(document.querySelectorAll('.gal-thumbs button'), function (x) { x.setAttribute('aria-current', String(x === b)); });
    } else if (b.dataset.copy) {
      var done = function () { b.textContent = 'คัดลอกแล้ว'; setTimeout(function () { b.textContent = 'คัดลอก'; }, 1500); };
      var fallback = function () { var r = document.createRange(); r.selectNodeContents(b.parentNode.querySelector('b')); var s = getSelection(); s.removeAllRanges(); s.addRange(r); };
      try { navigator.clipboard.writeText(b.dataset.copy).then(done, fallback); } catch (er) { fallback(); }
    }
  });
  function go() { if (!STATE) return; render(); window.scrollTo(0, 0); }
  // เปลี่ยนหน้าโดยไม่โหลดใหม่ ตัวกรองที่เลือกไว้จึงไม่หาย
  document.addEventListener('click', function (e) {
    var a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || a.target || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    var u = a.href.replace(/#$/, '');
    if (!STATE || (u !== ROOT && !(u.indexOf(ROOT + 'land/') === 0 && /^\d+\.html$/.test(u.slice(ROOT.length + 5))))) return;
    e.preventDefault();
    if (u !== location.href) history.pushState(null, '', u);
    go();
  });
  window.addEventListener('popstate', go);
  window.addEventListener('resize', function () { if (route().view === 'home') drawContours(); });

  // ---------- โหลดข้อมูล ----------
  // data/site.json บนเว็บช้ากว่าที่ admin บันทึก 1–2 นาที จึงถาม GitHub โดยตรงควบคู่กัน แล้วใช้ชุดที่ใหม่กว่า
  // GitHub ให้ถามได้ 60 ครั้ง/ชั่วโมงต่อเน็ตหนึ่งวง ถ้าถามไม่ได้ก็ใช้ data/site.json ตามเดิม
  var CFG = window.BL_CONFIG || {}, DIR = CFG.dir ? CFG.dir.replace(/\/+$/, '') + '/' : '';
  var repoUrl = [CFG.owner, CFG.repo].map(encodeURIComponent).join('/');
  var FRESH_URL = CFG.owner && CFG.repo ? 'https://api.github.com/repos/' + repoUrl + '/contents/' + DIR + 'data/site.json' + (CFG.branch ? '?ref=' + encodeURIComponent(CFG.branch) : '') : '';
  var FRESH_GAP = 30 * 1000, PAUSE_KEY = 'bl-fresh-pause';
  var lastJson = '', booting = true, loading = false, freshAt = 0, freshBusy = false, gotFresh = false;

  function pausedUntil() { try { return Number(localStorage.getItem(PAUSE_KEY)) || 0; } catch (e) { return 0; } }
  function pause(until) { try { localStorage.setItem(PAUSE_KEY, String(until)); } catch (e) {} }

  function apply(text, fresh) {
    if (text === lastJson) { gotFresh = gotFresh || fresh; return; }
    var data = JSON.parse(text), cur = STATE ? n(STATE.rev) : -1, rev = n(data.rev);
    if (!data.lands || !data.settings) throw new Error('bad data');
    // ห้ามย้อนกลับไปใช้ข้อมูลเก่ากว่าที่แสดงอยู่
    if (rev < cur || (rev === cur && gotFresh && !fresh)) return;
    var first = !STATE, flip = S && (S.showPrice === false) !== (data.settings.showPrice === false);
    if (flip) { ui.minP = ui.maxP = ''; if (/^p-/.test(ui.sort)) ui.sort = 'new'; }
    lastJson = text; STATE = data; S = data.settings; gotFresh = gotFresh || fresh;
    if (first) { render(); return; }
    var y = window.scrollY;
    if (route().view === 'home' && document.getElementById('results') && !flip) refreshHome(); else render();
    window.scrollTo(0, y);
  }

  // อัปเดตหน้าแรกทีละส่วน ไม่แตะช่องค้นหาและตัวกรองที่ลูกค้ากำลังใช้
  function refreshHome() {
    var t = document.createElement('template');
    t.innerHTML = page(route());
    ['.top', '.hero h1', '.hero p', '.stats', 'footer', '.callbar'].forEach(function (sel) {
      var a = app.querySelector(sel), b = t.content.querySelector(sel);
      if (a && b) { if (a.outerHTML !== b.outerHTML) a.replaceWith(b); } else if (a) a.remove(); else if (b) app.appendChild(b);
    });
    document.title = S.siteName;
    var p = document.getElementById('f-province'), v = p.value;
    p.innerHTML = opts(provinces(), v, 'ทุกจังหวัด');
    if (p.value !== v) { p.value = ''; ui.province = ''; }
    if (window.UI) window.UI.syncSelect(p);
    refreshResults();
  }

  function loadFresh() {
    if (!FRESH_URL || freshBusy || Date.now() < pausedUntil()) return Promise.resolve();
    freshBusy = true; freshAt = Date.now();
    var limit = window.AbortSignal && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined;
    return fetch(FRESH_URL, { headers: { Accept: 'application/vnd.github.raw+json' }, cache: 'no-store', signal: limit }).then(function (r) {
      // ใกล้เต็มโควตาแล้วให้ถามห่างขึ้น
      var left = r.headers.get('X-RateLimit-Remaining'); FRESH_GAP = left !== null && n(left) < 20 ? 5 * 60 * 1000 : 30 * 1000;
      if (r.ok) return r.text().then(function (text) { apply(text, true); });
      // โควตาเต็ม: หยุดถามจนถึงเวลาที่ GitHub บอก
      if (r.status === 403 || r.status === 429) pause(Math.min(n(r.headers.get('X-RateLimit-Reset')) * 1000 || Infinity, Date.now() + 60 * 60 * 1000));
    }).catch(function () {}).then(function () { freshBusy = false; });
  }
  function loadSite() {
    if (loading) return Promise.resolve();
    loading = true;
    return fetch('data/site.json?v=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
      .then(function (text) { apply(text, false); })
      .catch(function () {}).then(function () { loading = false; });
  }
  function start() {
    Promise.all([loadSite().then(readSaved), loadFresh()]).then(function () {
      booting = false;
      if (!STATE) { app.innerHTML = '<div class="loading">โหลดข้อมูลไม่สำเร็จ กรุณารีเฟรชหน้าอีกครั้ง</div>'; return; }
      if (route().view === 'land' && !findLand(route().id)) render(); // รอครบทั้งสองทางแล้วจึงบอกว่าไม่พบ
    });
  }
  function comeBack() { listen(); if (!STATE) return; loadSite(); if (!streamOk && Date.now() - freshAt > FRESH_GAP) loadFresh(); }

  // Firebase (ถ้าตั้งค่าไว้): ต่อสายค้างไว้ admin บันทึกเมื่อไหร่หน้านี้เปลี่ยนเอง ปิดสายเมื่อไม่ได้เปิดดูเพื่อไม่ให้เต็มโควตา
  var FB = String((CFG.firebase || {}).url || '').replace(/\/+$/, ''), stream = null, streamOk = false;
  function listen() {
    if (!FB || !window.EventSource || document.visibilityState !== 'visible' || (stream && stream.readyState !== 2)) return;
    var es = stream = new EventSource(FB + '/live.json');
    es.addEventListener('put', function (e) {
      try {
        var d = JSON.parse(e.data).data;
        streamOk = true;
        if (d && typeof d.data === 'string') apply(d.data, true);
      } catch (er) {}
    });
    es.addEventListener('cancel', function () { streamOk = false; es.close(); });
    es.onerror = function () { streamOk = false; };
  }
  function hangUp() { if (stream) stream.close(); stream = null; streamOk = false; }

  // admin เพิ่งบันทึกในเบราว์เซอร์เดียวกัน: ใช้ข้อมูลชุดนั้นได้เลย ไม่ต้องถาม GitHub
  function applySaved(text) { if (STATE && text && text.charAt(0) === '{') try { apply(text, true); } catch (e) {} }
  // เปิดหน้าใหม่ภายใน 10 นาทีหลังบันทึก: ใช้ชุดที่ admin ฝากไว้ ถึงโควตา GitHub เต็มก็ยังเห็นของใหม่
  function readSaved() {
    var text = ''; try { text = localStorage.getItem('bl-saved') || ''; } catch (e) {}
    var m = /"rev":(\d+)/.exec(text.slice(-40));
    if (m && Date.now() - n(m[1]) < 10 * 60 * 1000) applySaved(text);
  }
  window.addEventListener('storage', function (e) { if (e.key === 'bl-saved') applySaved(e.newValue); });

  // รูปที่เพิ่งลงยังไม่ขึ้นบนเว็บ: ดึงจาก GitHub ก่อน ถ้าไม่มีจริง ๆ ใช้ภาพแทน
  app.addEventListener('error', function (e) {
    var el = e.target; if (el.tagName !== 'IMG') return;
    var src = el.getAttribute('src') || '';
    if (/^uploads\//.test(src) && CFG.owner && CFG.repo) el.src = 'https://raw.githubusercontent.com/' + repoUrl + '/' + (CFG.branch ? encodeURIComponent(CFG.branch) : 'HEAD') + '/' + DIR + src;
    else el.outerHTML = B.noPhoto();
  }, true);

  app.innerHTML = B.skHome();
  start(); listen();
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') comeBack(); else hangUp(); });
  window.addEventListener('pagehide', hangUp);
  window.addEventListener('pageshow', function (e) { if (e.persisted) comeBack(); });
  window.addEventListener('focus', comeBack);
  // หน้าที่เปิดค้างไว้เช็กจากไฟล์บนเว็บเท่านั้น จะได้ไม่กินโควตา
  setInterval(function () { if (document.visibilityState === 'visible') { listen(); if (STATE) loadSite(); } }, 60000);
})();
