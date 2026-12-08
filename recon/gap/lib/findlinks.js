// 在省级统计局首页里找含"分市/各市/市州"的链接
const { get, strip } = require('./fetch.js');
const urls = process.argv.slice(2);
(async () => {
  for (const u of urls) {
    try {
      const r = await get(u);
      const links = [...r.text.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]{0,60}?)<\/a>/g)]
        .map((m) => [m[1], strip(m[2]).replace(/\s+/g, '')])
        .filter(([h, t]) => /分市|各市|市州|市\(州\)|地区生产总值/.test(t));
      console.log(`== ${u} (${r.status}) hits=${links.length}`);
      for (const [h, t] of links.slice(0, 15)) console.log(`  ${t} -> ${h}`);
    } catch (e) {
      console.log(`ERR ${u} ${e.message}`);
    }
  }
})();
