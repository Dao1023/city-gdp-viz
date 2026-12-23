/* 构建人均可支配收入图层数据：data/income.js
 *
 * 口径：全体居民人均可支配收入（元/人，当年价）
 * 主来源：第一财经城市研究所「新一线城市数据库」337 城 2016–2025 宏观面板
 *         （RichardHuang0001/china-city-atlas 归档，数值与各市统计公报直报值核对一致）
 * 补充来源：tjcn.org（2013–2023 各市统计公报）、tjgb.hongheiku.com（2024–2025 各市统计公报）
 * 缺口补录：build/supplement_2025.json 的 income（2025 公报/PDF 估算）及 byYear[*].income（2023–24 估算）
 * 缺失年：若公报同篇给出城镇/农村收入与常住人口城镇化率，按人口加权估算；旧抓取路径乘 1.036 校准，
 *         2026 年收入候选（黑龙江/四川统计年鉴）按原始加权值，不乘校准
 *
 * 输出：window.INCOME = { years, cities: {adcode:{n,p,v,m,r}}, refs, coverage }
 *   v: 每年数值（与 window.DATA.years 等长，2016 年前为 null）
 *   m: 0=缺、1=公报/数据库直报、2=城乡加权估算
 *   r: refs 下标，0=无来源链接
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildBulletinTable, buildHhkTable } from '../recon/livelihood/code/pipeline/livelihood-bulletins.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RECON = path.join(ROOT, 'recon/livelihood');
const SITE_JS = fs.readFileSync(path.join(ROOT, 'data/cities.js'), 'utf8');
const ctx = { window: {} };
vm.runInNewContext(SITE_JS, ctx);
const DATA = ctx.window.DATA;
const YEARS = DATA.years;
const K0 = YEARS.indexOf(2016);
const K1 = YEARS.length - 1;
if (K0 < 0) throw new Error('cities.js 缺少 2016 年');

const site = new Map(DATA.cities.map((c) => [String(c.i), c]));
const PANEL_FILE = path.join(RECON, 'external/macro_panel_2016_2025_337.csv');
const SUPPLEMENT_FILE = path.join(ROOT, 'build/supplement_2025.json');
const PANEL_SOURCE = 'https://www.datayicai.com/mcp/zhicheng';
const CALIBRATION = 1.036;
const SUPPLEMENT = fs.existsSync(SUPPLEMENT_FILE) ? JSON.parse(fs.readFileSync(SUPPLEMENT_FILE, 'utf8')) : {};
const supplementIncome = new Map(Object.entries(SUPPLEMENT.income || {}));
const supplementIncomeByYear = SUPPLEMENT.byYear || {};
const supplementIncomeCount = supplementIncome.size
  + Object.values(supplementIncomeByYear).reduce((n, row) => n + Object.keys(row.income || {}).length, 0);

function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift();
  return rows.filter((r) => r.some((x) => x !== '')).map((cells) => {
    const out = {};
    head.forEach((h, i) => { out[h] = cells[i]; });
    return out;
  });
}

/* ---------- 1. 面板（2016–2025 直报） ---------- */
const panel = new Map(); // adcode -> Map(year -> {v, url})
if (fs.existsSync(PANEL_FILE)) {
  const rows = parseCsv(fs.readFileSync(PANEL_FILE, 'utf8'));
  const h = Object.keys(rows[0] || {});
  const yi = h.indexOf('year');
  const ci = h.indexOf('place_id');
  const ii = h.indexOf('全体居民人均可支配收入 (元)');
  if (yi < 0 || ci < 0 || ii < 0) throw new Error('面板 CSV 列名不符');
  const incomeKey = h[ii];
  for (const r of rows) {
    const ad = String(r.place_id || '');
    const y = Number(r.year);
    const v = Number(r[incomeKey]);
    if (!ad || !Number.isFinite(y) || !(v > 0)) continue;
    if (!site.has(ad)) continue; // 三沙、阿里无地图面
    let m = panel.get(ad);
    if (!m) panel.set(ad, (m = new Map()));
    m.set(y, { v, url: PANEL_SOURCE });
  }
}

/* ---------- 2. 公报解析（直报 + 城乡分量） ---------- */
const tj = buildBulletinTable();
const hh = buildHhkTable();
const bulletin = new Map(); // adcode-year -> best record
function score(r) {
  return (r.income > 0 ? 100 : 0)
    + (r.incomeUrban > 0 && r.incomeRural > 0 ? 30 : 0)
    + (r.urbanRate > 0 ? 10 : 0)
    + (r.pop > 0 ? 2 : 0);
}
function addBulletin(ad, y, r) {
  if (!site.has(String(ad))) return;
  const key = String(ad) + '-' + y;
  const old = bulletin.get(key);
  if (!old || score(r) > score(old)) bulletin.set(key, r);
}
for (const [ad, arr] of Object.entries(tj.years)) for (const r of arr) addBulletin(ad, r.year, r);
for (const [ad, byYear] of Object.entries(hh.byCity)) for (const y of [2024, 2025]) if (byYear[y]) addBulletin(ad, y, byYear[y]);

/* ---------- 3. 城镇化率补全（城市最近年 → 省中位 → 全国中位） ---------- */
const rateByCity = new Map(); // ad -> Map(year -> rate)
const provByCity = new Map(DATA.cities.map((c) => [String(c.i), c.p]));
for (const [key, r] of bulletin) {
  if (!(r.urbanRate > 0 && r.urbanRate <= 100)) continue;
  const ad = key.split('-')[0];
  let m = rateByCity.get(ad);
  if (!m) rateByCity.set(ad, (m = new Map()));
  m.set(Number(key.split('-')[1]), r.urbanRate);
}
const provRates = new Map(); // year -> Map(province -> [rates])
const nationalRates = new Map(); // year -> [rates]
for (const [ad, m] of rateByCity) {
  const prov = provByCity.get(ad) || '';
  for (const [y, rate] of m) {
    let pm = provRates.get(y);
    if (!pm) provRates.set(y, (pm = new Map()));
    if (!pm.has(prov)) pm.set(prov, []);
    pm.get(prov).push(rate);
    if (!nationalRates.has(y)) nationalRates.set(y, []);
    nationalRates.get(y).push(rate);
  }
}
const median = (a) => {
  const b = a.filter((x) => Number.isFinite(x)).sort((x, y) => x - y);
  return b.length ? b[Math.floor(b.length / 2)] : null;
};
function rateFor(ad, y) {
  const own = rateByCity.get(ad);
  if (own) {
    let best = null, bestD = 99;
    for (const [yy, v] of own) {
      const d = Math.abs(yy - y);
      if (d < bestD) { bestD = d; best = v; }
    }
    if (best != null && bestD <= 3) return best;
  }
  const prov = provByCity.get(ad);
  const pv = provRates.get(y)?.get(prov);
  if (pv && pv.length) return median(pv);
  return median(nationalRates.get(y) || []);
}

/* ---------- 4. 逐年取值 ---------- */
const yearLabel = (y) => String(y);
const refs = [null];
const refIndex = new Map();
function ref(url) {
  if (!url) return 0;
  let i = refIndex.get(url);
  if (!i) { i = refs.length; refs.push(url); refIndex.set(url, i); }
  return i;
}

const cities = {};
const coverage = {};
for (let k = K0; k <= K1; k++) coverage[YEARS[k]] = { direct: 0, estimated: 0, total: 0, missing: 0 };

for (const c of DATA.cities) {
  const ad = String(c.i);
  const v = new Array(YEARS.length).fill(null);
  const m = new Array(YEARS.length).fill(0);
  const r = new Array(YEARS.length).fill(0);
  for (let k = K0; k <= K1; k++) {
    const y = YEARS[k];
    // 顶层 income 为 2025 年第一批公报补录；byYear[*].income 为后续按年补录。两者只填空值。
    const sup = (y === 2025 ? supplementIncome.get(ad) : null) || supplementIncomeByYear[y]?.income?.[ad];
    if (sup && Number.isFinite(Number(sup.value)) && Number(sup.value) > 0) {
      v[k] = Math.round(Number(sup.value) * 10) / 10;
      m[k] = sup.estimated ? 2 : 1;
      r[k] = ref(sup.url);
      if (sup.estimated) coverage[y].estimated++;
      else coverage[y].direct++;
      coverage[y].total++;
      continue;
    }
    const p = panel.get(ad)?.get(y);
    if (p && p.v > 0) {
      v[k] = Math.round(p.v * 10) / 10;
      m[k] = 1;
      r[k] = ref(p.url);
      coverage[y].direct++;
      coverage[y].total++;
      continue;
    }
    const b = bulletin.get(ad + '-' + y);
    if (b) {
      if (b.income > 0) {
        v[k] = Math.round(b.income * 10) / 10;
        m[k] = 1;
        r[k] = ref(b.url);
        coverage[y].direct++;
        coverage[y].total++;
        continue;
      }
      if (b.incomeUrban > 0 && b.incomeRural > 0) {
        const ur = rateFor(ad, y);
        if (ur != null && ur >= 10 && ur <= 100) {
          const raw = b.incomeUrban * ur / 100 + b.incomeRural * (1 - ur / 100);
          if (raw > 0) {
            v[k] = Math.round(raw * CALIBRATION * 10) / 10;
            m[k] = 2;
            r[k] = ref(b.url);
            coverage[y].estimated++;
            coverage[y].total++;
            continue;
          }
        }
      }
    }
    coverage[y].missing++;
  }
  // 只保留有至少一个值的城市，减小文件
  if (v.some((x) => x != null)) cities[ad] = { n: c.n, p: c.p, v, m, r };
}

/* ---------- 5. 写文件 ---------- */
const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: '全体居民人均可支配收入（元/人，当年价）',
  method: '2016–2025 优先采用第一财经城市研究所 337 城宏观面板（与各市统计公报直报值核对一致）；缺失年用同篇公报城镇/农村收入按常住人口城镇化率加权估算；旧公报抓取路径乘 1.036 校准，2026 年黑龙江/四川统计年鉴候选按原始加权值不乘校准；2016 年前不展示',
  range: [2016, 2025],
  panelSource: PANEL_SOURCE,
  supplement: { file: 'build/supplement_2025.json', income: supplementIncomeCount },
  refs,
  coverage,
  cities,
};
const js = '/* 自动生成，勿手改。构建脚本 build/build_income.mjs */\nwindow.INCOME=' + JSON.stringify(out) + ';\n';
fs.writeFileSync(path.join(ROOT, 'data/income.js'), js);
console.log('wrote data/income.js', (js.length / 1024).toFixed(1) + 'KB', 'cities', Object.keys(cities).length, 'refs', refs.length - 1);
console.log('coverage', coverage);
