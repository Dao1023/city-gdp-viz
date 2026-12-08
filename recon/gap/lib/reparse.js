const fs = require('fs');
const path = require('path');
const D = path.join(__dirname, '..', 'work', 'hh');

const RE = /(地区生产总值|生产总值|国内生产总值)\s*(?:（[^）]{0,10}）)?\s*[^。；，]{0,30}?(-?\d+(?:\.\d+)?)\s*(亿元|万元)/;

const rows = {};
for (const f of fs.readdirSync(D)) {
  const m = f.match(/^(.+)_(\d{4})\.txt$/);
  if (!m) continue;
  const [, city, y] = m;
  const raw = fs.readFileSync(path.join(D, f), 'utf8').replace(/\s+/g, '');
  if (raw.length < 50) continue;
  const hit = raw.match(RE);
  if (!hit) continue;
  let v = parseFloat(hit[2]);
  if (hit[3] === '万元') v = +(v / 10000).toFixed(4);
  const idx = raw.indexOf(hit[0]);
  rows[city + '|' + y] = rows[city + '|' + y] || [];
  rows[city + '|' + y].push({ v, s: raw.slice(idx, idx + 70) });
}
for (const [k, arr] of Object.entries(rows).sort()) {
  const vals = [...new Set(arr.map((a) => a.v))];
  console.log(`${k}\t${vals.join('/')}\t${arr[0].s}`);
}
