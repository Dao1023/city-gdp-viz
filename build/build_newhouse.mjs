/* 构建官方公报新房均价 + 新房房价收入比：data/newhouse.js
 *
 * 口径（与二手房层严格分开）：
 *   新房均价 = 各市 2024/2025 年国民经济和社会发展统计公报中的
 *              新建商品房销售额 ÷ 销售面积（元/㎡）；仅萍乡 2025 为新建商品住宅口径。
 *              147 条中 144 条为销售额÷销售面积推算，3 条为公报直接报告。
 *              该指标不是二手房均价，也不是挂牌价或价格指数。
 *   新房房价收入比 = 100㎡ × 当年新房均价（元/㎡） ÷ 当年全体居民人均可支配收入（元/年）
 *                   按人均口径、100㎡ 统一假设，不是官方发布口径；与二手房房价收入比不可比。
 *   任一项缺失则留空；不插值、不回推。
 *
 * 输入：recon/house/research/candidates_official_2024_2025.csv
 *       data/cities.js（年份轴与城市名单）
 *       data/income.js（同城同年全体居民人均可支配收入，含标注的估算）
 * 输出：window.NEWHOUSE = { ..., coverage, cities:{adcode:{v, ratio, rec}} }
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'recon/house/research/candidates_official_2024_2025.csv');
const AREA = 100;

const loadWindow = (rel, key) => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
  return ctx.window[key];
};
const DATA = loadWindow('data/cities.js', 'DATA');
const INCOME = loadWindow('data/income.js', 'INCOME') || { cities: {} };
const YEARS = DATA.years;
const cityByAd = new Map(DATA.cities.map((c) => [String(c.i), c]));
const K0 = YEARS.indexOf(2024);
const K1 = YEARS.indexOf(2025);
if (K0 < 0 || K1 < 0) throw new Error('cities.js 缺少 2024/2025 年份轴');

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
  const head = rows.shift().map((h) => h.replace(/^\uFEFF/, ''));
  return rows.filter((r) => r.some((x) => x !== '')).map((cells) => {
    const out = {};
    head.forEach((h, i) => { out[h] = cells[i]; });
    return out;
  });
}

const raw = parseCsv(fs.readFileSync(SRC, 'utf8'));
if (raw.length !== 147) throw new Error('官方新房候选应为 147 行，实际 ' + raw.length);
const byAd = new Map();
const seen = new Set();
for (const r of raw) {
  const ad = String(r.adcode || '').trim();
  const y = Number(r.year);
  const v = Number(r.value);
  if (!cityByAd.has(ad)) throw new Error('候选行 adcode 不在 335 城名单: ' + ad + ' ' + r.city);
  if (y !== 2024 && y !== 2025) throw new Error('候选行年份超出 2024–2025: ' + ad + ' ' + y);
  if (!Number.isFinite(v) || !(v > 0)) throw new Error('候选行价格非正数: ' + ad + ' ' + y);
  if (String(r.unit || '').trim() !== '元/㎡') throw new Error('候选行单位不是元/㎡: ' + ad + ' ' + y);
  if (!['derived_sales_amount_over_area', 'reported_direct'].includes(r.basis)) throw new Error('未知 basis: ' + r.basis);
  if (!['commodity_housing_total', 'commodity_residential'].includes(r.scope)) throw new Error('未知 scope: ' + r.scope);
  if (!/^https?:\/\//.test(r.source_url || '')) throw new Error('来源 URL 缺失: ' + ad + ' ' + y);
  const key = ad + '-' + y;
  if (seen.has(key)) throw new Error('重复的 城市-年份 新房记录: ' + key);
  seen.add(key);
  let m = byAd.get(ad);
  if (!m) byAd.set(ad, (m = new Map()));
  m.set(y, {
    value: Math.round(v * 10) / 10,
    basis: r.basis,
    scope: r.scope,
    url: r.source_url,
    publisher: r.publisher || '',
    sourceName: r.source_name || '',
    retrieved: r.retrieved_at || '',
    areaWanSqm: r.area_wan_sqm === '' ? null : Number(r.area_wan_sqm),
    salesAmountYi: r.sales_amount_yi === '' ? null : Number(r.sales_amount_yi),
  });
}

const cities = {};
const coverage = { 2024: { price: 0, ratio: 0 }, 2025: { price: 0, ratio: 0 } };
for (const [ad, rows] of byAd) {
  const v = new Array(YEARS.length).fill(null);
  const ratio = new Array(YEARS.length).fill(null);
  const rec = {};
  const incArr = (INCOME.cities && INCOME.cities[ad] && INCOME.cities[ad].v) || [];
  for (let k = K0; k <= K1; k++) {
    const y = YEARS[k];
    const row = rows.get(y);
    if (!row) continue;
    v[k] = row.value;
    coverage[y].price++;
    rec[y] = row;
    const inc = incArr[k];
    if (inc > 0) {
      ratio[k] = Math.round((row.value * AREA / inc) * 10) / 10;
      coverage[y].ratio++;
    }
  }
  cities[ad] = { v, ratio, rec };
}

const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: '官方统计公报新房销售均价（元/㎡，当年价；非二手房）',
  sourceName: '各市 2024–2025 年国民经济和社会发展统计公报（红黑统计公报库转载；逐城原文链接见记录）',
  sourceUrl: 'https://tjgb.hongheiku.com/',
  method: '新房均价 = 新建商品房（全口径，含住宅、办公楼、商业营业用房）销售额 ÷ 销售面积（元/㎡）；仅萍乡 2025 为新建商品住宅口径。2024 年 76 城、2025 年 71 城；147 条中 144 条为销售额÷销售面积推算、3 条为公报直接报告。与二手房均价口径不同，不可混用。新房房价收入比 = 100㎡ × 当年新房均价 ÷ 当年全体居民人均可支配收入（按人均口径、100㎡ 统一假设；未按户均人口或套均面积折算，不是官方发布口径）；仅当年新房均价与收入均有值才计算。',
  range: [YEARS[K0], YEARS[K1]],
  ratioRange: [YEARS[K0], YEARS[K1]],
  area: AREA,
  coverage,
  cities,
};
const js = '/* 自动生成，勿手改。构建脚本 build/build_newhouse.mjs */\nwindow.NEWHOUSE=' + JSON.stringify(out) + ';\n';
fs.writeFileSync(path.join(ROOT, 'data/newhouse.js'), js);
console.log('rows', raw.length, 'cities', Object.keys(cities).length, 'wrote data/newhouse.js', (js.length / 1024).toFixed(1) + 'KB');
console.log('coverage', coverage);
