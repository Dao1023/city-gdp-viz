// 红黑统计公报库 harvest：按城市名站内搜索 -> wp-json 全文 -> 抽 GDP
const fs = require('fs');
const path = require('path');
const { get, strip } = require('./fetch.js');

const OUT = path.join(__dirname, '..', 'work', 'hh');
fs.mkdirSync(OUT, { recursive: true });

const NAMES = process.argv.slice(2);

function pickGdp(text) {
  // 返回 [{v, snip, kw}]
  const out = [];
  const re = /(地区生产总值|生产总值|国内生产总值)/g;
  let m;
  while ((m = re.exec(text))) {
    const seg = text.slice(m.index, m.index + 160).replace(/\s+/g, ' ');
    const num = seg.match(/(?:达到|为|是|约|完成|实现|总值)\s*(-?\d+(?:\.\d+)?)\s*(亿元|万元)/);
    if (num) {
      let v = parseFloat(num[1]);
      if (num[2] === '万元') v = +(v / 10000).toFixed(2);
      out.push({ v, kw: m[1], snip: seg.slice(0, 110) });
    }
    if (out.length > 4) break;
  }
  return out;
}

(async () => {
  for (const name of NAMES) {
    let s;
    try {
      s = await get('https://tjgb.hongheiku.com/wp-json/wp/v2/search?search=' + encodeURIComponent(name) + '&per_page=100&subtype=post');
    } catch (e) { console.log(`ERR search ${name} ${e.message}`); continue; }
    let items = [];
    try { items = JSON.parse(s.text); } catch { console.log(`ERR json ${name}`); continue; }
    const cands = items.filter((it) => /统计公报/.test(it.title) && new RegExp(name).test(it.title));
    const rows = [];
    for (const it of cands) {
      const ym = it.title.match(/(20\d{2})\s*年/);
      if (!ym) continue;
      const year = +ym[1];
      let p;
      try {
        p = await get('https://tjgb.hongheiku.com/wp-json/wp/v2/posts/' + it.id);
        var j = JSON.parse(p.text);
      } catch { continue; }
      const html = (j && j.content && j.content.rendered) || '';
      const isImg = /<img/.test(html) && strip(html).trim().length < 40;
      const text = strip(html);
      const picks = isImg ? [] : pickGdp(text);
      fs.writeFileSync(path.join(OUT, `${name}_${year}.txt`), text);
      if (picks.length) {
        rows.push({ year, id: it.id, url: 'https://tjgb.hongheiku.com/?p=' + it.id, v: picks[0].v, n: picks.length, snip: picks[0].snip });
      } else {
        rows.push({ year, id: it.id, url: 'https://tjgb.hongheiku.com/?p=' + it.id, v: null, img: isImg, len: text.length });
      }
    }
    rows.sort((a, b) => b.year - a.year);
    console.log(`\n## ${name}`);
    for (const r of rows) {
      if (r.year < (+process.env.MIN||2022)) continue;
      console.log(`  ${r.year}\t${r.v === null ? (r.img ? 'IMG' : 'NOFIND(' + r.len + ')') : r.v}\t${r.url}\t${r.snip || ''}`);
    }
  }
})();
