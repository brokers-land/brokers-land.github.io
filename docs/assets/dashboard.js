/* หน้าภาพรวมของผู้ดูแล: คำนวณจากประกาศและข้อมูลลูกค้าที่มีอยู่ ไม่ได้เก็บข้อมูลเพิ่ม */
(function () {
  'use strict';
  var B = window.BL, esc = B.esc, QUIET_DAYS = 7;

  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function days(from, to) { return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 864e5); }
  function active(c) { return c.status === 'talking' || c.status === 'visit'; }
  function sum(list) { return { n: list.length, value: list.reduce(function (t, l) { return t + B.n(l.price); }, 0) }; }

  // customers = null เมื่อยังไม่มีข้อมูลลูกค้า
  function calc(lands, customers, now) {
    var real = lands.filter(function (l) { return !l.sample; }), byId = {};
    lands.forEach(function (l) { byId[l.id] = l; });
    function st(s) { return real.filter(function (l) { return l.status === s; }); }
    function soldIn(prefix) { return sum(st('sold').filter(function (l) { return (l.soldDate || '').indexOf(prefix) === 0; })); }
    var r = {
      available: sum(st('available')), reserved: sum(st('reserved')), soldMonth: soldIn(now.slice(0, 7)), soldYear: soldIn(now.slice(0, 4)),
      samples: lands.filter(function (l) { return l.sample; }).length,
      checks: []
    };
    real.filter(function (l) { return l.status !== 'sold'; }).forEach(function (l) {
      var miss = [];
      if (!(l.images || []).length) miss.push('รูป'); if (!B.n(l.price)) miss.push('ราคา'); if (!B.hasCoords(l)) miss.push('พิกัดแผนที่'); if (!(l.desc || '').trim()) miss.push('คำอธิบาย');
      if (miss.length) r.checks.push({ land: l.id, title: B.code(l) + ' ' + l.title, text: 'ยังไม่มี' + miss.join(', ') });
      if (l.published === false) r.checks.push({ land: l.id, title: B.code(l) + ' ' + l.title, text: 'ซ่อนอยู่ ลูกค้ายังไม่เห็นประกาศนี้' });
    });
    var shown = lands.filter(function (l) { return l.sample && l.published; }).length;
    if (shown) r.checks.push({ tab: 'lands', title: 'ประกาศตัวอย่าง ' + shown + ' รายการ', text: 'ยังแสดงให้ลูกค้าเห็นบนหน้าเว็บ' });
    if (!customers) return r;

    var cs = customers.map(function (c) {
      var last = c.logs.slice().sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : b.id - a.id; })[0];
      return { c: c, last: last, seen: last ? last.date : c.created };
    });
    var act = cs.filter(function (x) { return active(x.c); });
    r.status = { talking: 0, visit: 0, deal: 0, lost: 0 };
    customers.forEach(function (c) { r.status[c.status]++; });
    r.active = act.length;
    r.follow = act.filter(function (x) { return x.c.follow && days(now, x.c.follow) <= 7; }).map(function (x) { return { c: x.c, last: x.last, left: days(now, x.c.follow) }; })
      .sort(function (a, b) { return a.left - b.left; });
    // มีวันนัดแล้วไม่นับว่าเงียบ เพราะอยู่ในรายการติดตามหรือมีแผนอยู่แล้ว
    r.quiet = act.filter(function (x) { return !x.c.follow && days(x.seen, now) >= QUIET_DAYS; }).map(function (x) { return { c: x.c, last: x.last, ago: days(x.seen, now) }; })
      .sort(function (a, b) { return b.ago - a.ago; });
    r.interest = lands.filter(function (l) { return l.status !== 'sold'; }).map(function (l) {
      var who = customers.filter(function (c) { return c.lands.indexOf(l.id) >= 0; }), since = l.listed;
      return { l: l, n: who.length, act: who.filter(active).length, age: since ? Math.max(0, days(since, now)) : null };
    }).filter(function (x) { return !x.l.sample || x.n; }).sort(function (a, b) { return b.n - a.n || (b.age || 0) - (a.age || 0); });
    r.recent = [];
    customers.forEach(function (c) { c.logs.forEach(function (g) { r.recent.push({ c: c, g: g }); }); });
    r.recent.sort(function (a, b) { return a.g.date < b.g.date ? 1 : a.g.date > b.g.date ? -1 : b.g.id - a.g.id; });
    r.recent = r.recent.slice(0, 5);
    customers.forEach(function (c) {
      var ls = c.lands.map(function (i) { return byId[i]; }).filter(Boolean);
      if (c.status === 'deal') ls.filter(function (l) { return l.status === 'available'; }).forEach(function (l) { if (ls.length === 1) r.checks.unshift({ land: l.id, title: B.code(l) + ' ' + l.title, text: c.name + ' ตกลงซื้อแล้ว แต่ประกาศยังเป็นพร้อมขาย' }); });
      if (active(c) && ls.length && ls.every(function (l) { return l.status === 'sold'; })) r.checks.unshift({ cust: c.id, title: c.name, text: 'แปลงที่สนใจขายไปแล้ว ลองเสนอแปลงอื่น' });
    });
    return r;
  }

  // ---------- หน้าจอ ----------
  function money(v) { return v ? B.priceShort(v) : '-'; }
  function tile(label, value, sub, tab) { return '<button class="dash-tile" data-dash="tab" data-to="' + tab + '"><span>' + label + '</span><b>' + value + '</b><small>' + sub + '</small></button>'; }
  function panel(title, hint, body, cls) { return '<section class="panel' + (cls ? ' ' + cls : '') + '"><h2>' + title + '</h2>' + (hint ? '<p class="dash-hint">' + hint + '</p>' : '') + body + '</section>'; }
  function empty(t) { return '<p class="muted dash-empty">' + t + '</p>'; }
  function row(title, text, side, attr, cls) {
    return '<button class="dash-row" ' + attr + '><span class="dash-row-t"><b>' + esc(title) + '</b><small>' + esc(text) + '</small></span>' + (side ? '<span class="dash-side' + (cls ? ' ' + cls : '') + '">' + esc(side) + '</span>' : '') + '</button>';
  }
  function cust(id) { return 'data-dash="cust" data-id="' + id + '"'; }
  function bar(label, sub, n, max, attr) {
    return '<button class="dash-bar" ' + attr + '><span class="dash-bar-h"><span>' + esc(label) + '</span><b>' + n + ' คน</b></span><span class="dash-track"><i style="width:' + (max ? n / max * 100 : 0) + '%"></i></span>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</button>';
  }
  function snip(x) { return x.last ? x.last.text : 'ยังไม่มีบันทึกการคุย'; }

  function html(lands, crm) {
    var r = calc(lands, crm.data ? crm.data.customers : null, today()), has = !!crm.data;
    var month = new Date().toLocaleDateString('th-TH', { month: 'long' });
    var out = '<div class="dash-tiles">' +
      tile('พร้อมขาย', r.available.n + ' แปลง', 'มูลค่า ' + money(r.available.value), 'lands') +
      tile('ติดจอง', r.reserved.n + ' แปลง', 'มูลค่า ' + money(r.reserved.value), 'lands') +
      tile('ขายได้เดือน' + month, r.soldMonth.n + ' แปลง', money(r.soldMonth.value) + ' · ทั้งปี ' + r.soldYear.n + ' แปลง ' + money(r.soldYear.value), 'lands') +
      tile('ลูกค้าที่ยังคุยอยู่', has ? r.active + ' คน' : '-', has ? 'นัดดูที่ ' + r.status.visit + ' คน' : 'ยังไม่มีข้อมูล', 'crm') + '</div>' +
      (r.samples ? '<p class="dash-hint">ยอดด้านบนไม่นับประกาศตัวอย่าง ' + r.samples + ' รายการ</p>' : '');
    var checks = panel('ควรจัดการ', '', r.checks.length ? r.checks.map(function (c) {
      return row(c.title, c.text, '', c.cust ? cust(c.cust) : c.land ? 'data-edit="' + c.land + '"' : 'data-dash="tab" data-to="' + c.tab + '"');
    }).join('') : empty('ข้อมูลประกาศครบถ้วนแล้ว'));
    if (!has) {
      var wait = crm.state === 'loading' || crm.state === 'idle';
      return out + '<div class="dash-grid"><div>' + panel('ลูกค้า', '', wait ? empty('กำลังโหลดข้อมูลลูกค้า…') : empty(crm.error || 'ยังไม่ได้ตั้งค่าที่เก็บข้อมูลลูกค้า') + '<button class="btn" data-dash="tab" data-to="crm">ไปหน้าลูกค้า</button>') + '</div><div>' + checks + '</div></div>';
    }
    var follow = panel('ต้องติดตาม', 'นัดที่ถึงกำหนดแล้วและภายใน 7 วัน', r.follow.length ? r.follow.map(function (x) {
      return row(x.c.name + (x.c.phone ? ' · ' + x.c.phone : ''), snip(x), x.left < 0 ? 'เลยมา ' + -x.left + ' วัน' : x.left === 0 ? 'วันนี้' : 'อีก ' + x.left + ' วัน', cust(x.c.id), x.left <= 0 ? 'late' : '');
    }).join('') : empty('ไม่มีนัดในช่วงนี้'));
    var quiet = panel('เงียบไปนาน', 'ยังไม่จบ ไม่มีวันนัด และไม่ได้คุยมา ' + QUIET_DAYS + ' วันขึ้นไป', r.quiet.length ? r.quiet.map(function (x) {
      return row(x.c.name + (x.c.phone ? ' · ' + x.c.phone : ''), snip(x), x.ago + ' วัน', cust(x.c.id));
    }).join('') : empty('ไม่มีลูกค้าที่ถูกทิ้งไว้'));
    var recent = panel('คุยล่าสุด', '', r.recent.length ? r.recent.map(function (x) { return row(x.c.name, x.g.text, B.fmtDate(x.g.date), cust(x.c.id)); }).join('') : empty('ยังไม่มีบันทึกการคุย'));
    var maxI = r.interest.length ? r.interest[0].n : 0;
    var interest = panel('แปลงไหนมีคนสนใจ', 'นับลูกค้าทุกสถานะ เฉพาะแปลงที่ยังไม่ขาย', r.interest.length ? r.interest.map(function (x) {
      return bar(B.code(x.l) + ' ' + x.l.title, (x.n ? 'ยังคุยอยู่ ' + x.act + ' คน' : 'ยังไม่มีคนถาม') + (x.age != null ? ' · ลงประกาศมา ' + x.age + ' วัน' : ''), x.n, maxI, 'data-dash="land" data-id="' + x.l.id + '"');
    }).join('') : empty('ไม่มีประกาศที่ยังขายอยู่'));
    var names = window.CRM.STATUS, maxS = Math.max.apply(null, Object.keys(names).map(function (k) { return r.status[k]; })), done = r.status.deal + r.status.lost;
    var funnel = panel('ลูกค้าอยู่ขั้นไหน', done ? 'คุยจบแล้ว ' + done + ' คน ตกลงซื้อ ' + r.status.deal + ' คน (' + Math.round(r.status.deal / done * 100) + '%)' : 'ยังไม่มีลูกค้าที่คุยจบ',
      Object.keys(names).map(function (k) { return bar(names[k], '', r.status[k], maxS, 'data-dash="status" data-id="' + k + '"'); }).join(''));
    return out + '<div class="dash-grid"><div>' + follow + quiet + recent + '</div><div>' + checks + interest + funnel + '</div></div>';
  }

  window.DASH = { calc: calc, html: html };
})();
