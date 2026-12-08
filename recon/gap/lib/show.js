// 从 work/<city>.json 里抽取"地区生产总值"上下文，输出候选数值
const fs = require('fs');
const path = require('path');
const WORK = path.join(__dirname, '..', 'work');
const { around } = require('./fetch.js');

const names = process.argv.slice(2);
const files = names.length
  ? names.map((n) => n + '.json')
  : fs.readdirSync(WORK).filter((f) => /\.json$/.test(f) && f !== 'cities.json');

for (const f of files) {
  const p = path.join(WORK, f);
  if (!fs.existsSync(p)) { console.log('MISSING', f); continue; }
  const r = JSON.parse(fs.readFileSync(p, 'utf8'));
  console.log(`\n##### ${r.n} (${r.prov}) host=${r.host || '-'} avail=${(r.availableYears || []).join(',')}`);
  for (const [y, b] of Object.entries(r.bulletins || {})) {
    if (!b.ok) { console.log(`  [${y}] ${b.reason}`); continue; }
    const body = b.text;
    const hits = around(body, '地区生产总值', 120, 420);
    const hits2 = hits.length ? hits : around(body, '生产总值', 120, 420);
    console.log(`  [${y}] ${b.url} len=${b.len}`);
    if (!hits2.length) console.log('      !! 无"生产总值"字样');
    else console.log('      ' + hits2.slice(0, 2).map((s) => s.replace(/\s+/g, ' ')).join('\n      ---\n      '));
  }
}
