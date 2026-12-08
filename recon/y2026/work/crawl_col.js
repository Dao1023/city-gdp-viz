// Crawl a province stats-bureau column, collect article links, fetch each, extract GDP sentence.
const { get, toText } = require('./fetchlib');

async function listColumn(base, pages = 6, filter = /前三季度/) {
  const found = new Map();
  for (let p = 0; p < pages; p++) {
    const u = p === 0 ? base : base.replace(/\/$/, '') + `/index_${p}.shtml`;
    const r = await get(u);
    if (!r.text || r.status >= 400) break;
    let n = 0;
    for (const m of r.text.matchAll(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,140}?)<\/a>/gi)) {
      const t = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, '');
      if (!filter.test(t)) continue;
      let h; try { h = new URL(m[1], r.url).href; } catch (e) { continue; }
      if (found.has(h)) continue;
      found.set(h, t); n++;
    }
    if (!n) break;
  }
  return [...found.entries()];
}

const CITY = ['南宁', '柳州', '桂林', '梧州', '北海', '防城港', '钦州', '贵港', '玉林', '百色', '贺州', '河池', '来宾', '崇左'];
const PROV_CITIES = {
  广西: CITY,
  云南: ['昆明', '曲靖', '玉溪', '保山', '昭通', '丽江', '普洱', '临沧', '楚雄', '红河', '文山', '西双版纳', '大理', '德宏', '怒江', '迪庆'],
};

function parseGdp(text) {
  const clean = text.replace(/\s+/g, '');
  const out = [];
  // sentence windows around 生产总值
  for (const m of clean.matchAll(/生产总值[^。]{0,80}?([\d]{2,6}(?:\.[\d]{1,4})?)亿元/g)) {
    out.push({ kind: 'abs', val: parseFloat(m[1]), ctx: clean.slice(Math.max(0, m.index - 30), m.index + m[0].length + 20) });
  }
  const gm = clean.match(/按不变价格计算[，,]?[^。]{0,40}?同比(?:增长|下降)([\d.]+)%/);
  const gm2 = clean.match(/同比(?:增长|下降)([\d.]+)%/);
  return { abs: out, growth: gm ? parseFloat(gm[1]) : (gm2 ? parseFloat(gm2[1]) : null) };
}

(async () => {
  const base = process.argv[2];
  const pages = parseInt(process.argv[3] || '6', 10);
  const links = await listColumn(base, pages);
  console.error('links', links.length);
  const out = [];
  for (const [u, t] of links) {
    const r = await get(u);
    const txt = toText(r.text);
    const p = parseGdp(txt);
    const pub = (txt.match(/(20\d\d-\d\d-\d\d)\s*\d\d:\d\d/) || [])[1] || '';
    out.push({ title: t, url: u, status: r.status, published: pub, abs: p.abs.slice(0, 3), growth: p.growth, len: txt.length });
    console.error('  ', t.slice(0, 20), p.abs.length, p.growth);
  }
  require('fs').writeFileSync(process.argv[4] || 'crawl_out.json', JSON.stringify(out, null, 1));
  for (const o of out) console.log(JSON.stringify(o));
})();
