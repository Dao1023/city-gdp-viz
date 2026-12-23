/* 构建房价 + 房价收入比图层数据：data/house.js
 *
 * 房价口径：年度二手房均价（元/㎡，当年价）
 *   来源：Lucewood/Git- 公开统计快照 data/raw/real/house_price_observed.csv
 *         （原始汇编：聚汇数据年度二手房均价，观测年份 2011–2024）
 *   仅使用观测值，不使用该项目 data/house_price_history.csv 中回推/插值的序列。
 *   同名映射后覆盖 242 个地级单元；西藏为省级汇总、石河子为县级市，均不纳入。
 *
 * 房价收入比（用户口径：房价 ÷ 年人均可支配收入）：
 *   = 100㎡ × 二手房均价（元/㎡） ÷ 当年全体居民人均可支配收入（元/年）
 *   单位：年（一个人在零消费假设下购买 100㎡ 住房所需年数）。
 *   100㎡ 为统一可负担性假设；采用人均而非家庭口径，未按户均人口/套均面积调整。
 *   收入取 data/income.js 中同城同年数值（含直报与标注的估算值）；任一项缺失则留空。
 *
 * 输出：window.HOUSE = { years 对齐 data/cities.js, range, ratioRange, source..., coverage, cities:{adcode:{v,ratio}} }
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'recon/house/lucewood/house_price_observed.csv');
const SOURCE_URL = 'https://github.com/Lucewood/Git-/blob/master/data/raw/real/house_price_observed.csv';
const AREA = 100;

const loadWindow = (rel, key) => {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, rel), 'utf8'), ctx);
  return ctx.window[key];
};
const DATA = loadWindow('data/cities.js', 'DATA');
const INCOME = loadWindow('data/income.js', 'INCOME') || { cities: {} };
const YEARS = DATA.years;
const siteByName = new Map(DATA.cities.map((c) => [c.n, c]));

// 源表的简称 -> 本站地图中的地级单元名称（逐条人工核对，仅 7 个别名）
const ALIASES = {
  '吉林市': '吉林',
  '阿拉善': '阿拉善盟',
  '大理': '大理州',
  '红河': '红河州',
  '西双版纳': '西双版纳州',
  '文山': '文山州',
  '德宏': '德宏州',
};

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
    head.forEach((h, i) => { out[h.replace(/^\uFEFF/, '')] = cells[i]; });
    return out;
  });
}

const raw = parseCsv(fs.readFileSync(SRC, 'utf8'));
const priceByAd = new Map();
const unmatched = new Map();
const seenSource = new Set();
for (const r of raw) {
  const srcName = String(r.city || '').trim();
  const y = Number(r.year);
  const price = Number(r.price);
  if (!srcName || !Number.isFinite(y) || !(price > 0)) continue;
  const name = ALIASES[srcName] || srcName;
  const c = siteByName.get(name);
  if (!c) { unmatched.set(srcName, (unmatched.get(srcName) || 0) + 1); continue; }
  const ad = String(c.i);
  let m = priceByAd.get(ad);
  if (!m) priceByAd.set(ad, (m = new Map()));
  const key = ad + '-' + y;
  if (seenSource.has(key)) throw new Error('重复的 城市-年份 房价记录: ' + key);
  seenSource.add(key);
  m.set(y, { value: price, rawSource: r.source });
}
console.log('source rows', raw.length, 'matched cells', seenSource.size, 'matched cities', priceByAd.size,
  'unmatched labels', [...unmatched.entries()]);

const DROP_UNMATCHED = new Set(['西藏', '石河子']);
for (const name of unmatched.keys()) {
  if (!DROP_UNMATCHED.has(name)) throw new Error('出现未映射的房价城市名: ' + name + '（请核对后加入 ALIASES 或明确排除）');
}

const K_PRICE0 = YEARS.indexOf(2011);
const K_PRICE1 = YEARS.indexOf(2024);
const K_RATIO0 = YEARS.indexOf(2016);
const K_RATIO1 = YEARS.indexOf(2024);
if (K_PRICE0 < 0 || K_RATIO0 < 0) throw new Error('cities.js 年份范围不足');

const cities = {};
const coverage = {};
for (let k = K_PRICE0; k <= K_PRICE1; k++) coverage[YEARS[k]] = { price: 0, ratio: 0 };

for (const c of DATA.cities) {
  const ad = String(c.i);
  const prices = priceByAd.get(ad);
  if (!prices) continue;
  const v = new Array(YEARS.length).fill(null);
  const ratio = new Array(YEARS.length).fill(null);
  const incArr = (INCOME.cities && INCOME.cities[ad] && INCOME.cities[ad].v) || [];
  for (let k = K_PRICE0; k <= K_PRICE1; k++) {
    const y = YEARS[k];
    const p = prices.get(y);
    if (p) {
      const pv = Math.round(p.value * 10) / 10;
      v[k] = pv;
      coverage[y].price++;
      const inc = incArr[k];
      if (k >= K_RATIO0 && k <= K_RATIO1 && inc > 0) {
        ratio[k] = Math.round((pv * AREA / inc) * 10) / 10;
        coverage[y].ratio++;
      }
    }
  }
  if (v.some((x) => x != null)) cities[ad] = { v, ratio };
}

const out = {
  generated: new Date().toISOString().slice(0, 10),
  source: '年度二手房均价（元/㎡，当年价）',
  sourceName: 'Lucewood/Git- 公开统计快照 · 原始汇编：聚汇数据年度二手房均价',
  sourceUrl: SOURCE_URL,
  method: '房价取观察值（2011–2024，逐年二手房均价；不使用回推或插值）。房价收入比 = 100㎡ × 当年二手房均价 ÷ 当年全体居民人均可支配收入；仅房价与收入均有数据的年份计算；按人均口径、未按家庭户规模折算，100㎡ 为统一假设，不是官方发布口径。',
  range: [YEARS[K_PRICE0], YEARS[K_PRICE1]],
  ratioRange: [YEARS[K_RATIO0], YEARS[K_RATIO1]],
  area: AREA,
  coverage,
  cities,
};
const js = '/* 自动生成，勿手改。构建脚本 build/build_house.mjs */\nwindow.HOUSE=' + JSON.stringify(out) + ';\n';
fs.writeFileSync(path.join(ROOT, 'data/house.js'), js);
console.log('wrote data/house.js', (js.length / 1024).toFixed(1) + 'KB', 'cities', Object.keys(cities).length);
console.log('coverage', coverage);
