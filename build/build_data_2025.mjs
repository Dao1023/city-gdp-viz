/**
 * build_data_2025.mjs —— 生成 data/cities.js（含 2025 年公报补录）
 *
 * 基础数据仍来自 CEIC 解析缓存；GDP / 人均 GDP 的缺口来自
 * build/supplement_2025.json：2025 年公报、面板补录，2022 年 GDP 历史基期补缺，以及 2024 年面板补录。
 * 逐条附来源 URL；estimated=true 的人均 GDP 为 GDP÷年末常住人口推算值。
 * 可重复运行：node build/build_data_2025.mjs
 *
 * 输入：
 *   recon/cache/gdp.json、match.json、pgdp.csv
 *   build/supplement_2025.json
 * 输出：
 *   data/cities.js  window.DATA={years,cities:[{i,n,p,dv,v,pg,s,pgSrc,gdpSrc,pgEst}],nat,natN,supplement}
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RECON = path.join(ROOT, 'recon', 'cache');
const OUT = path.join(ROOT, 'data');
const SUPPLEMENT_FILE = path.join(ROOT, 'build', 'supplement_2025.json');
fs.mkdirSync(OUT, { recursive: true });

const Y0 = 1990, Y1 = 2025;
const years = [];
for (let y = Y0; y <= Y1; y++) years.push(y);
const K2025 = years.indexOf(2025);

/* ---------------- 1. 原始 GDP ---------------- */
const gdp = JSON.parse(fs.readFileSync(path.join(RECON, 'gdp.json'), 'utf8'));
const match = JSON.parse(fs.readFileSync(path.join(RECON, 'match.json'), 'utf8'));
const byFull = new Map();
for (const r of match.results) byFull.set(r.full, r);

/* ---------------- 2. 人均 GDP（CSV，带引号） ---------------- */
function parseCsvLine(line) {
  const o = []; let c = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"') { if (line[i + 1] === '"') { c += '"'; i++; } else q = false; }
      else c += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { o.push(c); c = ''; }
    else c += ch;
  }
  o.push(c);
  return o;
}
const pgdpByCol = new Map();
try {
  const txt = fs.readFileSync(path.join(RECON, 'pgdp.csv'), 'utf8').replace(/^\uFEFF/, '');
  const rows = txt.split(/\r?\n/).filter(l => l.length).map(parseCsvLine);
  const hdr = rows[0];
  const yi = new Map();
  for (let r = 0; r < rows.length; r++) {
    const v = rows[r][0];
    if (!v) continue;
    const yy = parseInt(v, 10);
    if (yy >= 1900 && yy <= 2100) yi.set(r, yy);
  }
  const cols = [];
  for (let c = 1; c < hdr.length; c++) {
    const name = (hdr[c] || '').trim();
    if (name) cols.push([c, name]);
  }
  for (const [r, yy] of yi) {
    for (const [c, name] of cols) {
      const raw = (rows[r][c] || '').replace(/[, ]/g, '');
      const val = raw === '' || raw === '-' || raw === 'NA' ? null : Number(raw);
      if (val === null || !isFinite(val)) continue;
      if (!pgdpByCol.has(name)) pgdpByCol.set(name, {});
      pgdpByCol.get(name)[yy] = val;
    }
  }
} catch (e) {
  console.error('[warn] 人均GDP 解析失败：', e.message);
}

/* ---------------- 3. 组装城市 ---------------- */
const cities = [];
const missingAdcode = [];
for (const full of gdp.names) {
  const r = byFull.get(full);
  const series = gdp.data[full] || {};
  const v = years.map(y => {
    const x = series[y];
    return (x === null || x === undefined || !isFinite(x)) ? null : Math.round(x * 10 * 10) / 10;
  });
  const pgFull = full.replace('国内生产总值:', '国内生产总值:人均:');
  const pgs = pgdpByCol.get(full.replace('国内生产总值:', '国内生产总值:人均:')) || pgdpByCol.get(pgFull) || {};
  const pg = years.map(y => {
    const x = pgs[y];
    return (x === null || x === undefined || !isFinite(x)) ? null : Math.round(x);
  });
  const prov = full.split(':')[1] || '';
  const cityName = full.split(':')[2] || prov;
  if (!r || !r.adcode) { missingAdcode.push(full); continue; }
  cities.push({
    i: String(r.adcode),
    n: cityName === prov ? prov : cityName,
    p: prov,
    dv: r.dvName,
    v,
    pg,
  });
}
cities.sort((a, b) => a.i.localeCompare(b.i));

/* ---------------- 4. 成果补录：只填空值，不覆盖已有历史值 ---------------- */
const supplement = JSON.parse(fs.readFileSync(SUPPLEMENT_FILE, 'utf8'));
const PANEL_SOURCE = supplement.panelSource || 'https://www.datayicai.com/mcp/zhicheng';
const byAd = new Map(cities.map(c => [c.i, c]));
let suppGdp = 0, suppPgdp = 0, skipped = [];
for (const [ad, rec] of Object.entries(supplement.gdp || {})) {
  const c = byAd.get(ad);
  if (!c) { skipped.push('gdp ' + ad); continue; }
  if (c.v[K2025] != null) continue;
  c.v[K2025] = Math.round(rec.value * 10) / 10;
  (c.s ||= {}).gdp = rec.url;
  (c.gdpSrc ||= {})[2025] = rec.url;
  suppGdp++;
}
for (const [ad, rec] of Object.entries(supplement.pgdp || {})) {
  const c = byAd.get(ad);
  if (!c) { skipped.push('pgdp ' + ad); continue; }
  if (c.pg[K2025] != null) continue;
  c.pg[K2025] = Math.round(rec.value);
  (c.s ||= {}).pgdp = rec.url;
  (c.pgSrc ||= {})[2025] = rec.url;
  if (rec.note) (c.pgNote ||= {})[2025] = rec.note;
  if (rec.estimated) (c.pgEst ||= []).push(2025);
  suppPgdp++;
}
const suppByYear = {};
let byGdp = 0, byPgdp = 0, byPgEst = 0;
for (const [ys, recs] of Object.entries(supplement.byYear || {})) {
  const y = Number(ys), k = years.indexOf(y);
  if (k < 0) { skipped.push('year ' + ys); continue; }
  suppByYear[y] = { gdp: 0, pgdp: 0, pgdpEstimated: 0 };
  for (const [ad, rec] of Object.entries(recs.gdp || {})) {
    const c = byAd.get(ad);
    if (!c) { skipped.push('gdp ' + y + ' ' + ad); continue; }
    if (c.v[k] != null || !(rec.value > 0)) continue;
    c.v[k] = Math.round(rec.value * 10) / 10;
    (c.gdpSrc ||= {})[y] = rec.url || PANEL_SOURCE;
    suppByYear[y].gdp++; byGdp++;
  }
  for (const [ad, rec] of Object.entries(recs.pgdp || {})) {
    const c = byAd.get(ad);
    if (!c) { skipped.push('pgdp ' + y + ' ' + ad); continue; }
    if (c.pg[k] != null || !(rec.value > 0)) continue;
    c.pg[k] = Math.round(rec.value);
    (c.pgSrc ||= {})[y] = rec.url || PANEL_SOURCE;
    if (rec.note) (c.pgNote ||= {})[y] = rec.note;
    if (rec.estimated) {
      (c.pgEst ||= []).push(y);
      suppByYear[y].pgdpEstimated++; byPgEst++;
    }
    suppByYear[y].pgdp++; byPgdp++;
  }
}

/* ---------------- 5. 全国汇总（本样本合计） ---------------- */
const nat = years.map((y, k) => {
  let s = 0, n = 0;
  for (const c of cities) { const x = c.v[k]; if (x != null) { s += x; n++; } }
  return n ? [Math.round(s), n] : [null, 0];
});

/* ---------------- 6. 体检 ---------------- */
const covByYear = years.map((y, k) => [y, cities.filter(c => c.v[k] != null).length]);
const nanCount = cities.reduce((a, c) => a + c.v.filter(x => x !== null && !isFinite(x)).length + c.pg.filter(x => x !== null && !isFinite(x)).length, 0);
const pg2025 = cities.filter(c => c.pg[K2025] != null).length;
const payload = {
  generated: new Date().toISOString().slice(0, 19),
  source: 'CEIC 导出（经 vegetarianwolf/dachuang 汇编），当年价，单位亿元；2025 年 GDP / 人均 GDP 另由各市统计公报与第一财经城市研究所宏观面板补充，部分人均 GDP 为 GDP÷常住人口推算值',
  years,
  cities,
  nat: nat.map(x => x[0]),
  natN: nat.map(x => x[1]),
  supplement: {
    year: 2025,
    file: 'build/supplement_2025.json',
    gdp: suppGdp + (suppByYear[2025]?.gdp || 0),
    pgdp: suppPgdp + (suppByYear[2025]?.pgdp || 0),
    pgdpEstimated: cities.filter(c => c.pg[K2025] != null && (c.pgEst || []).includes(2025)).length,
    byYear: {
      2022: { gdp: suppByYear[2022]?.gdp || 0, pgdp: suppByYear[2022]?.pgdp || 0, pgdpEstimated: suppByYear[2022]?.pgdpEstimated || 0 },
      2024: { gdp: suppByYear[2024]?.gdp || 0, pgdp: suppByYear[2024]?.pgdp || 0, pgdpEstimated: suppByYear[2024]?.pgdpEstimated || 0 },
      2025: suppByYear[2025] || { gdp: 0, pgdp: 0, pgdpEstimated: 0 },
    },
    panelSource: PANEL_SOURCE,
    note: '只补原文/面板可核验值，仅填空值、不覆盖已有历史值；2022 年 5 城 GDP 为第一财经历史基期面板补缺（非新推算）；estimated=true 的 pgdp 按当年 GDP÷对应年末常住人口推算（2025 兜底条目沿用 2024 年末人口，逐条见 note）。不插值、不回推。',
  },
};
const js = '/* 自动生成，勿手改。构建脚本 build/build_data_2025.mjs */\nwindow.DATA=' + JSON.stringify(payload) + ';\n';
fs.writeFileSync(path.join(OUT, 'cities.js'), js);
console.log('写出 data/cities.js', (Buffer.byteLength(js) / 1024).toFixed(1) + ' KB');
console.log('城市数', cities.length, '缺 adcode', missingAdcode.length);
console.log('2025 公报补录：GDP', suppGdp, '人均GDP', suppPgdp);
console.log('byYear 补录：GDP', byGdp, '人均GDP', byPgdp, '其中推算', byPgEst);
console.log('2025 人均GDP 覆盖', pg2025, '（含推算）');
console.log('NaN 值', nanCount, '跳过', skipped.join(',') || '无');
for (const y of [2024, 2025]) {
  const k = years.indexOf(y);
  console.log(y, 'GDP 覆盖', covByYear[k][1], '人均GDP 覆盖', cities.filter(c => c.pg[k] != null).length);
}
