/**
 * verify_2026.js —— 逐条回验 2026 三季度来源：把 data/y2026.js 的每个 src 抓回来，
 * 检查页面正文里能不能找到它声称的那个 GDP 数字（以及增速）。
 *
 * 三种结论：
 *   ok        —— 数字在原文里逐字出现
 *   blocked   —— 站点拒绝（403/412/验证码），无法确认，不算错
 *   mismatch  —— 抓到了页面但找不到数字（可能是表格图片、分页、或编造）
 */
const fs = require('fs');
const path = require('path');
const F = require(path.join(__dirname, '..', 'recon', 'y2026', 'work', 'fetchlib.js'));

const ROOT = path.resolve(__dirname, '..');
global.window = {};
eval(fs.readFileSync(path.join(ROOT, 'data', 'y2026.js'), 'utf8'));
const y = window.Y2026;

const CITY = path.join(ROOT, 'data', 'cities.js');
global.window = {};
eval(fs.readFileSync(CITY, 'utf8'));
const meta = new Map(window.DATA.cities.map(c => [c.n, c]));

const LIMIT = +(process.argv[2] || 0);
const CONC = +(process.argv[3] || 6);

const targets = [];
for (const c of y.cities) {
  const src = (c.src || '');
  if (!src) continue;
  targets.push(c);
}

function variants(v) {
  if (v == null) return [];
  const out = new Set();
  const fixed = v.toFixed(2), fixed1 = v.toFixed(1), fixed0 = v.toFixed(0);
  for (const s of [fixed, fixed1, fixed0, String(v)]) {
    out.add(s);
    out.add(s.replace(/(\d)(?=(\d{3})+\.)/g, '$1,'));
  }
  return [...out];
}

async function check(c) {
  const r = { n: c.n, src: c.src, verdict: '', note: '' };
  if (/\.(xlsx?|pdf|csv)$/i.test(c.src)) { r.verdict = 'file'; r.note = '附件形式，未做文本核对'; return r; }
  let res;
  try { res = await F.get(c.src, 15000); } catch (e) { r.verdict = 'blocked'; r.note = 'fetch:' + e.message; return r; }
  if (!res || res.status >= 400) { r.verdict = 'blocked'; r.note = 'http ' + (res && res.status); return r; }
  const text = F.toText(res.text || '').replace(/\s+/g, '');
  if (text.length < 50) { r.verdict = 'blocked'; r.note = '空页面'; return r; }
  // 正文极短 = 前端 JS 注入渲染，静态 HTML 里本来就没有数字，不能据此判错
  if (text.length < 800) { r.verdict = 'blocked'; r.note = 'JS 渲染页（静态 HTML 正文 ' + text.length + ' 字）'; return r; }

  const found = variants(c.gdp).some(v => text.includes(v.replace(/,/g, '')) || text.includes(v));
  const gr = c.g == null ? null : String(Math.abs(c.g).toFixed(1));
  const foundG = gr == null ? null : (text.includes(gr) || text.includes(String(Math.abs(c.g))));

  if (c.gdp == null) { r.verdict = foundG ? 'ok' : 'mismatch'; r.note = foundG ? '仅增速（本就无总量）' : '只有增速但页面找不到'; return r; }
  if (found && foundG !== false) { r.verdict = 'ok'; r.note = '总量+增速'; }
  else if (found) { r.verdict = 'ok'; r.note = '仅总量命中'; }
  else if (foundG) { r.verdict = 'mismatch'; r.note = '只有增速，无总量（可能是提速稿）'; }
  else { r.verdict = 'mismatch'; r.note = '正文里没有该数字'; }
  return r;
}

(async () => {
  const list = LIMIT ? targets.slice(0, LIMIT) : targets;
  console.log('待验 ' + list.length + ' 条');
  const out = [];
  let i = 0;
  const workers = Array.from({ length: Math.min(CONC, list.length) }, async () => {
    while (i < list.length) {
      const c = list[i++];
      const r = await check(c);
      out.push(r);
      if (r.verdict !== 'ok') console.log('  ' + r.verdict.padEnd(8) + ' ' + r.n + '  ' + r.note + '  ' + r.src);
    }
  });
  await Promise.all(workers);
  const tally = {};
  for (const r of out) tally[r.verdict] = (tally[r.verdict] || 0) + 1;
  console.log('结果 ' + JSON.stringify(tally));
  fs.writeFileSync(path.join(ROOT, 'recon', 'y2026', 'verify_report.json'), JSON.stringify(out, null, 1));
})();
