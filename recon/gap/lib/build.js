const fs = require('fs');
const path = require('path');
const recs = require('../records.js');

const out = {};
let ncities = 0, nvals = 0, n2024 = 0, n2025 = 0;
for (const r of recs) {
  const series = {};
  for (const [y, v] of Object.entries(r.series)) {
    series[y] = v;
    nvals++;
    if (y === '2025') n2025++;
    if (y === '2024') n2024++;
  }
  out[r.n] = {
    name: r.name,
    province: r.prov,
    unit: '亿元',
    caliber: r.caliber,
    src: (r.src || []).join(' ; '),
    src_kind: r.src_kind,
    note: r.note || '',
    reason: r.reason,
    series,
    sourceByYear: r.urls,
  };
  ncities++;
}
const p = path.join(__dirname, '..', 'gap_fill.json');
fs.writeFileSync(p, JSON.stringify(out, null, 1) + '\n');
console.log(`wrote ${p}: ${ncities} cities, ${nvals} values (2024:${n2024} 2025:${n2025})`);
