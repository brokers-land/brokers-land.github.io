// สร้าง docs/land/*.html ใหม่ทั้งหมดจาก docs/data/site.json (ปกติหน้า admin ทำให้เองทุกครั้งที่บันทึก)
const fs = require('fs'), path = require('path'), vm = require('vm');
const docs = path.join(__dirname, '..', 'docs'), out = path.join(docs, 'land');
const window = {}, ctx = vm.createContext({ window, URL, location: new URL('http://localhost/') });
for (const f of ['config.js', 'assets/common.js', 'assets/landpage.js']) vm.runInContext(fs.readFileSync(path.join(docs, f), 'utf8'), ctx);
const site = JSON.parse(fs.readFileSync(path.join(docs, 'data/site.json'), 'utf8')), root = window.LANDPAGE.siteUrl(window.BL_CONFIG);
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (/^\d+\.html$/.test(f)) fs.unlinkSync(path.join(out, f));
const lands = site.lands.filter(l => l.published);
for (const l of lands) fs.writeFileSync(path.join(out, l.id + '.html'), window.LANDPAGE.html(l, site.settings, root));
console.log('สร้างแล้ว ' + lands.length + ' หน้า');
