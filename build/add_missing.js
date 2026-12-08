/**
 * add_missing.js —— 把 recon/missing/gdp_missing.json（统计公报手工核对来的
 * 38 个自治州/地区/盟的当年价 GDP）并进主数据管线。
 *
 * 做法：把它们写成与 CEIC 导出完全同构的条目（gdp.json 的列 + match.json 的
 * 匹配项），这样 build_data.js 与 geo_build.js 都不用改逻辑就能一起吃进去。
 * 幂等：重复运行不会重复追加。
 *
 * 单位：gdp.json 是十亿人民币，missing 是亿元 → ÷10
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MISS = path.join(ROOT, 'recon', 'missing', 'gdp_missing.json');
const GDP = path.join(ROOT, 'recon', 'cache', 'gdp.json');
const MATCH = path.join(ROOT, 'recon', 'cache', 'match.json');
const CACHE = path.join(__dirname, 'cache', 'datav');

const miss = JSON.parse(fs.readFileSync(MISS, 'utf8'));
const gdp = JSON.parse(fs.readFileSync(GDP, 'utf8'));
const match = JSON.parse(fs.readFileSync(MATCH, 'utf8'));

/* 1. DataV 缓存：官方全称 → 要素属性 */
const byName = new Map();
for (const fn of fs.readdirSync(CACHE)) {
  if (!fn.endsWith('.json') || fn === 'provinces.json' || fn === 'prefectures.json') continue;
  const j = JSON.parse(fs.readFileSync(path.join(CACHE, fn), 'utf8'));
  if (!j.features) continue;
  for (const f of j.features) byName.set(f.properties.name, f.properties);
}

/* 2. 省名约定沿用 match.json（两码 → 简称） */
const provShort = new Map();
for (const r of match.results) {
  const parts = r.full.split(':');
  if (parts.length >= 3) provShort.set(String(r.adcode).slice(0, 2), parts[1]);
}

const have = new Set(match.results.map(r => r.adcode));
const report = [], added = [];
for (const [short, v] of Object.entries(miss)) {
  const series = {};
  for (const [y, val] of Object.entries(v.series || {})) {
    const n = Number(val);
    if (isFinite(n) && n > 0) series[y] = n / 10;   // 亿元 → 十亿
  }
  const years = Object.keys(series).length;
  if (!years) { report.push([short, 'NO_SERIES']); continue; }

  const cleanName = String(v.name || '').replace(/[（(][^）)]*[）)]/g, '').trim();  // 去掉"（州直属县市口径）"这类注
  const fp = byName.get(cleanName);
  if (!fp) { report.push([short, 'NO_FEATURE ' + v.name]); continue; }
  const ad = String(fp.adcode);
  if (have.has(ad)) { report.push([short, 'ALREADY ' + ad]); continue; }
  const provName = provShort.get(ad.slice(0, 2));
  if (!provName) { report.push([short, 'NO_PROV ' + ad]); continue; }

  const full = '国内生产总值:' + provName + ':' + short;
  gdp.names.push(full);
  gdp.data[full] = series;
  match.results.push({
    full, provName, cityName: short, norm: short, status: 'OK',
    adcode: ad, dvName: fp.name, level: 'city',
    src: 'stat-bulletin', srcUrl: v.src || '',
  });
  have.add(ad);
  added.push([short, ad, years]);
}

fs.writeFileSync(GDP, JSON.stringify(gdp));
fs.writeFileSync(MATCH, JSON.stringify(match));
console.log('新增 ' + added.length + ' 个单元：');
for (const [n, ad, y] of added) console.log('  ' + n + '  ' + ad + '  ' + y + ' 年');
console.log('跳过 ' + report.length + '：', report.map(x => x.join(' ')).join(' | '));
console.log('总计 ' + match.results.length + ' 个城市');
