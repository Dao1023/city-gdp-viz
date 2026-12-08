const fs = require('fs');
const path = require('path');
const W = path.join(__dirname, '..', 'work');
const { strip } = require('./fetch.js');

const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(W).filter(f => f.endsWith('.json') && !f.startsWith('_'));
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(path.join(W, f), 'utf8'));
  console.log('\n=== ' + j.n + ' (' + j.prov + ') host=' + j.host);
  for (const [y, b] of Object.entries(j.bulletins || {})) {
    if (!b.ok || !b.text) continue;
    const t = b.text.replace(/\s+/g, ' ');
    const hits = [];
    const re = /(地区生产总值|生产总值|全州生产总值|全市生产总值|国内生产总值)/g;
    let m;
    while ((m = re.exec(t)) && hits.length < 3) {
      const seg = t.slice(m.index, m.index + 90);
      if (/(亿元|万元|元)/.test(seg)) hits.push(seg);
    }
    console.log(`[${y}] "${hits[0] || '--'}"`);
    if (hits[1] && !/增长|增速/.test(hits[0])) console.log(`     2:"${hits[1]}"`);
  }
}
