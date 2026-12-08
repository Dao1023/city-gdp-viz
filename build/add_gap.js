/**
 * add_gap.js —— 把 recon/gap/gap_fill.json 并进主数据管线。
 *
 * 与 add_missing.js 的区别：add_missing 只新增"整城缺失"的单元，
 * 这里既要给已有城市补年份（2024/2025 这类面板滞后），也要能新增整城（如楚雄州）。
 *
 * 输入 schema 与 recon/missing/gdp_missing.json 一致：
 *   { "<城市简称>": { name, province, unit, series: {year: 亿元}, sourceByYear, ... } }
 *
 * 幂等：同一年份重复运行只覆盖、不追加。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const GAP = path.join(ROOT, 'recon', 'gap', 'gap_fill.json');
const GDP = path.join(ROOT, 'recon', 'cache', 'gdp.json');
const MATCH = path.join(ROOT, 'recon', 'cache', 'match.json');
const CACHE = path.join(__dirname, 'cache', 'datav');

if (!fs.existsSync(GAP)) { console.log('没有 ' + GAP + '，跳过'); process.exit(0); }

const gap = JSON.parse(fs.readFileSync(GAP, 'utf8'));
const gdp = JSON.parse(fs.readFileSync(GDP, 'utf8'));
const match = JSON.parse(fs.readFileSync(MATCH, 'utf8'));

/* DataV 全称 → 要素（给需要新建的单元用） */
const byName = new Map();
for (const fn of fs.readdirSync(CACHE)) {
  if (!fn.endsWith('.json') || fn === 'provinces.json' || fn === 'prefectures.json') continue;
  const j = JSON.parse(fs.readFileSync(path.join(CACHE, fn), 'utf8'));
  if (!j.features) continue;
  for (const f of j.features) byName.set(f.properties.name, f.properties);
}

/* 省简称约定（沿用 match.json） */
const provShort = new Map();
for (const r of match.results) {
  const parts = r.full.split(':');
  if (parts.length >= 3) provShort.set(String(r.adcode).slice(0, 2), parts[1]);
}

const byAd = new Map(match.results.map(r => [String(r.adcode), r]));
const byCity = new Map();
for (const r of match.results) {
  for (const key of [r.cityName, r.norm, r.dvName]) if (key) byCity.set(key, r);
}

const added = [], filled = [], skipped = [];
for (const [short, v] of Object.entries(gap)) {
  const series = {};
  for (const [y, val] of Object.entries(v.series || {})) {
    const n = Number(val);
    if (isFinite(n) && n > 0) series[y] = n / 10;      // 亿元 → 十亿
  }
  if (!Object.keys(series).every(() => true) || Object.keys(series).length === 0) {
    skipped.push([short, 'NO_SERIES']);
    continue;
  }

  const cleanName = String(v.name || '').replace(/[（(][^）)]*[）)]/g, '').trim();
  const fp = byName.get(cleanName) || byName.get(short);
  const ad = fp ? String(fp.adcode) : null;

  /* 先按 adcode 找，再按名字找 */
  let rec = ad ? byAd.get(ad) : null;
  if (!rec) rec = byCity.get(short) || byCity.get(cleanName) || null;

  if (rec) {
    const key = rec.full;
    if (!gdp.data[key]) gdp.data[key] = {};
    let n = 0;
    for (const [y, val] of Object.entries(series)) { gdp.data[key][y] = val; n++; }
    filled.push([short, rec.adcode, n]);
    continue;
  }

  /* 新增整城 */
  if (!ad) { skipped.push([short, 'NO_FEATURE ' + cleanName]); continue; }
  const provName = provShort.get(ad.slice(0, 2));
  if (!provName) { skipped.push([short, 'NO_PROV ' + ad]); continue; }
  const full = '国内生产总值:' + provName + ':' + short;
  gdp.names.push(full);
  gdp.data[full] = series;
  const recNew = {
    full, provName, cityName: short, norm: short, status: 'OK',
    adcode: ad, dvName: fp.name, level: 'city',
    src: 'stat-bulletin', srcUrl: v.src || '',
  };
  match.results.push(recNew);
  byAd.set(ad, recNew); byCity.set(short, recNew);
  added.push([short, ad, Object.keys(series).length]);
}

fs.writeFileSync(GDP, JSON.stringify(gdp));
fs.writeFileSync(MATCH, JSON.stringify(match));

console.log('补年份 ' + filled.length + ' 城：');
for (const [n, ad, k] of filled) console.log('  ' + n + '  ' + ad + '  +' + k + ' 年');
console.log('新增整城 ' + added.length + '：', added.map(x => x.join(' ')).join(' | '));
console.log('跳过 ' + skipped.length + '：', skipped.map(x => x.join(' ')).join(' | '));
console.log('总计 ' + match.results.length + ' 个城市');
