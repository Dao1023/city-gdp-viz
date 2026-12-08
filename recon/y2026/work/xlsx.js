// List xlsx hrefs found on a page (handles relative URLs)
const { get } = require('./fetchlib');
(async () => {
  const url = process.argv[2];
  const r = await get(url);
  const h = r.text;
  console.log('status', r.status, 'len', h.length);
  const set = new Set();
  for (const m of h.matchAll(/href=["']([^"']+\.(?:xlsx|xls|et|pdf|zip))["']/gi)) {
    try { set.add(new URL(m[1], r.url).href); } catch (e) {}
  }
  for (const s of set) console.log(s);
})();
