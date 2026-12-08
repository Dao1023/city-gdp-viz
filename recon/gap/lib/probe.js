// 探测一批 URL 的状态与标题/首段文本
const { get, strip } = require('./fetch.js');

const urls = process.argv.slice(2);
(async () => {
  for (const u of urls) {
    try {
      const r = await get(u, { timeout: 20000 });
      const t = strip(r.text).replace(/\s+/g, ' ').trim();
      const title = (r.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1].trim();
      console.log(`${r.status}\t${r.buf.length}\t${r.enc}\t${u}\n\tTITLE=${title}\n\t${t.slice(0, 220)}`);
    } catch (e) {
      console.log(`ERR\t${u}\t${e.message}`);
    }
  }
})();
