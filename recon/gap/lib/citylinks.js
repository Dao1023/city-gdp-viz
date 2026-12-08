// 抓城市门户首页，找"统计公报/统计局"链接
const { get, strip } = require('./fetch.js');
const hosts = process.argv.slice(2);
(async () => {
  for (const h of hosts) {
    try {
      const r = await get(h, { timeout: 15000 });
      const links = [...r.text.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]{0,80}?)<\/a>/g)]
        .map((m) => [m[1], strip(m[2]).replace(/\s+/g, '')])
        .filter(([u, t]) => /统计公报|统计局|统计信息/.test(t));
      console.log(`== ${h} ${r.status} ${r.buf.length}B links=${links.length}`);
      const seen = new Set();
      for (const [u, t] of links) {
        if (seen.has(t)) continue;
        seen.add(t);
        console.log(`  ${t} -> ${u}`);
        if (seen.size > 8) break;
      }
    } catch (e) {
      console.log(`ERR ${h} ${e.message}`);
    }
  }
})();
