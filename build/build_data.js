/**
 * build_data.js —— 把 CEIC 宽表（经 recon 解析后的 gdp.json）与边界匹配结果
 * 合成前端用的 data/cities.js。可复跑：node build/build_data.js
 *
 * 输入：
 *   recon/cache/gdp.json      {names:[], data:{列名:{年:值}}}  单位=十亿人民币
 *   recon/cache/match.json    {results:[{full,provName,cityName,norm,adcode,dvName,level}]}
 *   recon/cache/pgdp.csv      CEIC 人均 GDP 宽表（元/人）
 * 输出：
 *   data/cities.js            window.DATA = {years, cities:[{i,n,p,dv,v,pg}], nat, meta}
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const RECON = path.join(ROOT, 'recon', 'cache');
const OUT = path.join(ROOT, 'data');
fs.mkdirSync(OUT, { recursive: true });

const Y0 = 1990, Y1 = 2025;
const years = [];
for (let y = Y0; y <= Y1; y++) years.push(y);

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
const pgdpByCol = new Map(); // "国内生产总值:人均:河北:石家庄" -> {年:值}
try {
  const txt = fs.readFileSync(path.join(RECON, 'pgdp.csv'), 'utf8').replace(/^\uFEFF/, '');
  const rows = txt.split(/\r?\n/).filter(l => l.length).map(parseCsvLine);
  const hdr = rows[0];
  const yearCol = 0;
  const yi = new Map();
  for (let r = 0; r < rows.length; r++) {
    const v = rows[r][yearCol];
    if (!v) continue;
    let yy = parseInt(v, 10);
    if (yy >= 1900 && yy <= 2100) yi.set(r, yy);
  }
  const cols = [];
  for (let c = 1; c < hdr.length; c++) {
    const name = (hdr[c] || '').trim();
    if (!name) continue;
    cols.push([c, name]);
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
    return (x === null || x === undefined || !isFinite(x)) ? null : Math.round(x * 10 * 10) / 10; // 十亿→亿元, 1位小数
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
    n: cityName === prov ? prov : cityName, // 直辖市用省名
    p: prov,
    dv: r.dvName,
    v,
    pg,
  });
}
cities.sort((a, b) => a.i.localeCompare(b.i));

/* ---------------- 4. 全国汇总（本样本合计） ---------------- */
const nat = years.map((y, k) => {
  let s = 0, n = 0;
  for (const c of cities) { const x = c.v[k]; if (x != null) { s += x; n++; } }
  return n ? [Math.round(s), n] : [null, 0];
});

/* ---------------- 5. 体检 ---------------- */
const covByYear = years.map((y, k) => [y, cities.filter(c => c.v[k] != null).length]);
const growthStats = {};
for (let k = 1; k < years.length; k++) {
  const gs = [];
  for (const c of cities) {
    const a = c.v[k - 1], b = c.v[k];
    if (a > 0 && b != null) gs.push(b / a - 1);
  }
  gs.sort((x, y) => x - y);
  if (!gs.length) continue;
  const med = gs[Math.floor(gs.length / 2)];
  const big = gs.filter(g => Math.abs(g) > 0.2).length;
  growthStats[years[k]] = { n: gs.length, med: +(med * 100).toFixed(2), gt20: big };
}
const nanCount = cities.reduce((a, c) => a + c.v.filter(x => x !== null && !isFinite(x)).length, 0);

const payload = {
  generated: new Date().toISOString().slice(0, 19),
  source: 'CEIC 导出（经 vegetarianwolf/dachuang 汇编），当年价，单位亿元',
  years,
  cities,
  nat: nat.map(x => x[0]),
  natN: nat.map(x => x[1]),
};
const js = '/* 自动生成，勿手改。构建脚本 build/build_data.js */\nwindow.DATA=' + JSON.stringify(payload) + ';\n';
const outFile = path.join(OUT, 'cities.js');
fs.writeFileSync(outFile, js);
console.log('写出', outFile, (Buffer.byteLength(js) / 1024).toFixed(1) + ' KB');
console.log('城市数', cities.length, '缺 adcode', missingAdcode.length, missingAdcode.slice(0, 5));
console.log('NaN 值', nanCount);
console.log('逐年覆盖', covByYear.filter(([y]) => y >= 1990).map(([y, n]) => y + ':' + n).join(' '));
console.log('增速中位数/超20%城数(1992起)');
for (const [y, s] of Object.entries(growthStats)) if (y >= 1995) console.log(' ', y, 'n=' + s.n, 'med=' + s.med + '%', '|g|>20%:' + s.gt20);
const pgCov = cities.filter(c => c.pg.some(x => x != null)).length;
console.log('有人均GDP城市数', pgCov);
