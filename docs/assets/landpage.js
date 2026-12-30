/* สร้างไฟล์ land/<รหัส>.html ของแต่ละแปลง เพื่อให้ลิงก์ที่แชร์ใน LINE/Facebook ขึ้นรูป ชื่อ และราคาของแปลงนั้น
   ใช้ในหน้า admin ตอนบันทึก และใน scripts/build-land-pages.js
   ถ้าแก้ส่วนหัวหรือรายชื่อไฟล์ใน index.html ให้แก้ที่นี่ด้วย แล้วรัน node scripts/build-land-pages.js */
(function () {
  'use strict';
  var B = window.BL, esc = B.esc;

  function siteUrl(cfg) {
    if (/\.github\.io$/i.test(location.hostname)) return new URL('./', location.href).href.split(/[?#]/)[0];
    var host = cfg.owner + '.github.io';
    return 'https://' + host + '/' + (cfg.repo.toLowerCase() === host.toLowerCase() ? '' : encodeURIComponent(cfg.repo) + '/');
  }

  function summary(l, S) {
    var size = [[l.rai, 'ไร่'], [l.ngan, 'งาน'], [l.wa, 'ตร.ว.']].filter(function (p) { return B.n(p[0]); }).map(function (p) { return B.fmt(p[0], 2) + ' ' + p[1]; }).join(' ');
    return [l.status === 'available' ? '' : B.STATUS[l.status], S.showPrice === false ? 'สอบถามราคา' : B.priceShort(l.price), size, B.locText(l), l.type].filter(Boolean).join(' · ');
  }

  // l ต้องมาจากข้อมูลสาธารณะเท่านั้น (ประกาศที่ซ่อนและราคาที่ปิดไว้ถูกตัดออกแล้ว)
  function html(l, S, root) {
    var img = (l.images || []).map(function (i) { return typeof i === 'string' ? B.imgSrc(i) : ''; }).filter(Boolean)[0];
    var url = root + 'land/' + B.n(l.id) + '.html', desc = summary(l, S);
    function og(k, v) { return '  <meta property="og:' + k + '" content="' + esc(v) + '">\n'; }
    return '<!doctype html>\n<html lang="th">\n<head>\n  <meta charset="utf-8">\n  <base href="../">\n' +
      '  <meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '  <title>' + esc(l.title + ' | ' + S.siteName) + '</title>\n' +
      '  <meta name="description" content="' + esc(desc) + '">\n' +
      '  <link rel="canonical" href="' + esc(url) + '">\n' +
      '  <link rel="icon" href="assets/favicon.svg" type="image/svg+xml">\n  <link rel="apple-touch-icon" href="assets/apple-touch-icon.png">\n' +
      og('type', 'website') + og('locale', 'th_TH') + og('site_name', S.siteName) + og('title', l.title) + og('description', desc) + og('url', url) + og('image', root + (img || 'assets/share.png')) +
      '  <meta name="twitter:card" content="summary_large_image">\n' +
      '  <link rel="preconnect" href="https://fonts.googleapis.com">\n  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n' +
      '  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anuphan:wght@500;600;700&family=IBM+Plex+Sans+Thai:wght@400;500;600&family=IBM+Plex+Mono:wght@500&family=Sarabun:wght@400;500;600;700&display=swap">\n' +
      '  <link rel="stylesheet" href="assets/style.css">\n  <link rel="stylesheet" href="assets/site.css">\n</head>\n<body>\n  <div id="app"></div>\n' +
      '  <noscript><h1>' + esc(l.title) + '</h1><p>' + esc(desc) + '</p><p>กรุณาเปิด JavaScript เพื่อดูรายละเอียด</p></noscript>\n' +
      '  <script src="config.js"></script>\n  <script src="assets/ui.js"></script>\n  <script src="assets/common.js"></script>\n  <script src="assets/app.js"></script>\n</body>\n</html>\n';
  }

  window.LANDPAGE = { siteUrl: siteUrl, html: html };
})();
