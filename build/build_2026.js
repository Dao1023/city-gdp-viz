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

/* 并入 parts/*.json（8 组分工抓取的增量结果）。
   规则：parts 里的值只覆盖 null，不覆盖已有值；没有 src 的值一律丢弃（防编造）。 */
const PARTS = path.join(ROOT, 'recon', 'y2026', 'parts');
let merged = 0, noSrc = 0;
if (fs.existsSync(PARTS)) {
  for (const f of fs.readdirSync(PARTS)) {
    if (!f.endsWith('.json') || f.endsWith('.todo.json') || f.startsWith('_')) continue;
    let part;
    try { part = JSON.parse(fs.readFileSync(path.join(PARTS, f), 'utf8')); } catch (e) { console.log('跳过坏文件 ' + f); continue; }
    for (const [key, v] of Object.entries(part.cities || {})) {
      const q3 = v.q3 || {};
      if (q3.gdp_yi == null && q3.growth_pct == null) continue;
      if (!q3.src) { noSrc++; continue; }
      const tgt = j.cities[key] || (j.cities[key] = { adcode: v.adcode, prov: v.prov, dv: v.dv, q1: {}, h1: {}, q3: {} });
      if (tgt.adcode == null) tgt.adcode = v.adcode;
      const cur = tgt.q3 || {};
      tgt.q3 = {
        gdp_yi: cur.gdp_yi != null ? cur.gdp_yi : q3.gdp_yi,
        growth_pct: cur.growth_pct != null ? cur.growth_pct : q3.growth_pct,
        src: cur.src || q3.src,
        published: cur.published || q3.published || '',
        note: cur.note || q3.note || '',
      };
      merged++;
    }
  }
}
console.log('parts 并入 ' + merged + ' 条，缺 src 丢弃 ' + noSrc + ' 条');

const num = v => (v == null || v === '' || !isFinite(Number(v))) ? null : Number(v);

const cities = [];
let dropped = 0;
// 回源校验结果（build/verify_2026.js 产出）；ok=正文逐字命中，file=PDF/xlsx 附件，
// blocked=反爬或 JS 渲染，mismatch=页面能打开但数字没找到
const VF = {};
try {
  for (const x of require('../recon/y2026/verify_report.json')) VF[x.n] = x.verdict;
} catch (e) { /* 没跑过校验就留空 */ }
for (const [key, v] of Object.entries(j.cities || {})) {
  const q3 = v.q3 || {};
  const gdp = num(q3.gdp_yi), gr = num(q3.growth_pct);
  if (gdp == null && gr == null) { dropped++; continue; }
  const ad = String(v.adcode || key).trim();
  const n = nameByAd.get(ad) || key;
  cities.push({
    n, ad, p: v.prov || '',
    gdp, g: gr,
    src: q3.src || '', pub: q3.published || '',
    st: v.status || '',
    vf: VF[n] || '',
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
