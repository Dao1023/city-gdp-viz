/**
 * build_2026.js —— 把 recon/y2026/gdp_2026.json 收敛成前端用的 data/y2026.js。
 *
 * 2026 只有 1–9 月累计数，而且是"不变价同比"，与主序列的"全年名义增速"口径不同，
 * 所以单独成一个模块，不进年份动画。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'recon', 'y2026', 'gdp_2026.json');
const CITIES = path.join(ROOT, 'data', 'cities.js');
const OUT = path.join(ROOT, 'data', 'y2026.js');

if (!fs.existsSync(SRC)) { console.log('缺 ' + SRC); process.exit(1); }

/* 主数据集：adcode → {n, prov} */
global.window = {};
eval(fs.readFileSync(CITIES, 'utf8'));
const MAIN = window.DATA;
const nameByAd = new Map(MAIN.cities.map(c => [String(c.i), c.n]));

const j = JSON.parse(fs.readFileSync(SRC, 'utf8'));

const num = v => (v == null || v === '' || !isFinite(Number(v))) ? null : Number(v);

const cities = [];
let dropped = 0;
for (const [key, v] of Object.entries(j.cities || {})) {
  const q3 = v.q3 || {};
  const gdp = num(q3.gdp_yi), gr = num(q3.growth_pct);
  if (gdp == null && gr == null) { dropped++; continue; }
  const ad = String(v.adcode || key).trim();
  const n = nameByAd.get(ad) || key;
  cities.push({
    n, ad, p: v.prov || '',
    gdp, g: gr,
    y1: num((v.q1 || {}).gdp_yi), gr1: num((v.q1 || {}).growth_pct),
    h1: num((v.h1 || {}).gdp_yi), grh1: num((v.h1 || {}).growth_pct),
  });
}
cities.sort((a, b) => (b.g ?? -99) - (a.g ?? -99));

const provinces = [];
for (const [name, v] of Object.entries(j.provinces || {})) {
  const q3 = v.q3 || {};
  const gdp = num(q3.gdp_yi), gr = num(q3.growth_pct);
  if (gdp == null && gr == null) continue;
  provinces.push({ n: name, ad: String(v.adcode || ''), gdp, g: gr });
}
provinces.sort((a, b) => (b.g ?? -99) - (a.g ?? -99));

const payload = {
  meta: {
    asof: (j.meta || {}).asof || '',
    note: '2026 年 1–9 月累计；增速为不变价同比，与主序列的全年名义增速不可直接比较',
    n: cities.length,
    total: Object.keys(j.cities).length,
  },
  cities, provinces,
};

fs.writeFileSync(OUT, 'window.Y2026 = ' + JSON.stringify(payload) + ';\n');
const withG = cities.filter(c => c.g != null).length;
console.log('城市 ' + cities.length + '（有增速 ' + withG + '）/ 候选 ' + Object.keys(j.cities).length + '，丢弃 ' + dropped);
console.log('省级 ' + provinces.length);
console.log('输出 ' + OUT + '  ' + fs.statSync(OUT).size + ' B');
