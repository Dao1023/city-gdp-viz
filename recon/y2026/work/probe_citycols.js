const { get, toText } = require('./fetchlib');
const HOMES = [
  ['四川', 'https://tjj.sc.gov.cn/'],
  ['河南', 'https://tjj.henan.gov.cn/'],
  ['湖北', 'http://tjj.hubei.gov.cn/'],
  ['山东', 'http://tjj.shandong.gov.cn/'],
  ['广东', 'http://stats.gd.gov.cn/'],
  ['江苏', 'http://tj.jiangsu.gov.cn/'],
  ['浙江', 'https://tjj.zj.gov.cn/'],
  ['安徽', 'https://tjj.ah.gov.cn/'],
  ['湖南', 'http://tjj.hunan.gov.cn/'],
  ['河北', 'https://tjj.hebei.gov.cn/'],
  ['江西', 'http://tjj.jiangxi.gov.cn/'],
  ['陕西', 'https://tjj.shaanxi.gov.cn/'],
  ['福建', 'https://tjj.fujian.gov.cn/'],
  ['辽宁', 'https://tjj.ln.gov.cn/'],
  ['山西', 'https://tjj.shanxi.gov.cn/'],
  ['内蒙古', 'https://tj.nmg.gov.cn/'],
  ['贵州', 'http://stjj.guizhou.gov.cn/'],
];

(async () => {
  const chunk = 6;
  const all = [];
  for (let i = 0; i < HOMES.length; i += chunk) {
    const rs = await Promise.all(HOMES.slice(i, i + chunk).map(([n, u]) => get(u).then(r => ({ n, u, ...r }))));
    for (const r of rs) {
      const cand = new Map();
      for (const m of (r.text || '').matchAll(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,60}?)<\/a>/gi)) {
        const t = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, '');
        if (/(市州|市县|设区市|各市|区域经济|地方经济|州市|盟市)/.test(t) && t.length <= 12 && !/统计年鉴|公报/.test(t)) {
          let h; try { h = new URL(m[1], r.url).href; } catch (e) { continue; }
          if (!cand.has(h)) cand.set(h, t);
        }
      }
      all.push({ n: r.n, u: r.u, cand: [...cand.entries()].slice(0, 8) });
    }
  }
  require('fs').writeFileSync('city_cols.json', JSON.stringify(all, null, 1));
  for (const a of all) {
    console.log(`\n### ${a.n}`);
    for (const [h, t] of a.cand) console.log(`   ${t} :: ${h}`);
  }
})();
