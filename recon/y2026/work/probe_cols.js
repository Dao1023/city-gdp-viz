const { get, toText } = require('./fetchlib');
const PAGES = [
  ['北京', 'https://tjj.beijing.gov.cn/tjsj_31433/'],
  ['天津', 'https://stats.tj.gov.cn/tjsj_52032/'],
  ['河北', 'https://tjj.hebei.gov.cn/hbstjj/sj/sjcx'],
  ['山西', 'https://tjj.shanxi.gov.cn/tjsj/jdsj/'],
  ['内蒙古', 'https://tj.nmg.gov.cn/tjyw/fbyjd_11654/'],
  ['辽宁', 'https://tjj.ln.gov.cn/tjj/tjsj/sjfb/ydsj/index.shtml'],
  ['吉林', 'https://tjj.jl.gov.cn/tjsj/'],
  ['黑龙江', 'https://tjj.hlj.gov.cn/tjj/c106783/common_zfxxgk.shtml'],
  ['上海', 'https://tjj.sh.gov.cn/tjsj/index.html'],
  ['江苏', 'http://tj.jiangsu.gov.cn/col/col385/index.html'],
  ['浙江', 'https://tjj.zj.gov.cn/col/col1229129214/index.html'],
  ['安徽', 'https://tjj.ah.gov.cn/ssah/qwfbjd/tjsj/index.html'],
  ['福建', 'https://tjj.fujian.gov.cn/xxgk/jdsj/'],
  ['江西', 'http://tjj.jiangxi.gov.cn/col/col38595/index.html'],
  ['山东', 'http://tjj.shandong.gov.cn/col/col6279/index.html'],
  ['河南', 'https://tjj.henan.gov.cn/tjfw/zxfb/sjfbs/'],
  ['湖北', 'http://tjj.hubei.gov.cn/tjsj/sjkscx/tjyb/'],
  ['湖南', 'http://tjj.hunan.gov.cn/tjsj/'],
  ['广东', 'http://stats.gd.gov.cn/tjsj186/index.html'],
  ['广西', 'http://tjj.gxzf.gov.cn/tjsj/'],
  ['海南', 'https://stats.hainan.gov.cn/tjj/tjsu/'],
  ['重庆', 'https://tjj.cq.gov.cn/zwgk_233/fdzdgknr/tjxx/sjzl_55471/jdsj_55474/'],
  ['四川', 'https://tjj.sc.gov.cn/scstjj/c105855/ndsj.shtml'],
  ['贵州', 'http://stjj.guizhou.gov.cn/tjsj/sjcx/tjyb/'],
  ['云南', 'https://stats.yn.gov.cn/zwgk/zfxxgk/fdzdgknr/tjsj/'],
  ['陕西', 'https://tjj.shaanxi.gov.cn/tjsj/'],
  ['甘肃', 'https://tjj.gansu.gov.cn/tjj/c109477/xxgk_list.shtml'],
  ['青海', 'http://tjj.qinghai.gov.cn/tjData/'],
  ['宁夏', 'https://nxtj.gov.cn/tjsj/'],
  ['新疆', 'https://tjj.xinjiang.gov.cn/tjj/tjsj/'],
];

(async () => {
  const out = [];
  const chunk = 6;
  for (let i = 0; i < PAGES.length; i += chunk) {
    const rs = await Promise.all(PAGES.slice(i, i + chunk).map(([n, u]) => get(u).then(r => ({ n, u, ...r }))));
    for (const r of rs) {
      const hits = [];
      for (const m of (r.text || '').matchAll(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,100}?)<\/a>/gi)) {
        const t = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, '');
        if (/生产总值|分市|各市|市州|季度|1-9月|1—9月|前三季度|月报/.test(t) && !/统计年鉴/.test(t)) {
          let h; try { h = new URL(m[1], r.url).href; } catch (e) { continue; }
          hits.push([t.slice(0, 40), h]);
        }
      }
      out.push({ n: r.n, status: r.status, len: (r.text || '').length, err: r.err || '', hits: hits.slice(0, 20) });
    }
    process.stderr.write('.');
  }
  require('fs').writeFileSync('col_probe.json', JSON.stringify(out, null, 1));
  for (const o of out) {
    console.log(`\n### ${o.n} ${o.status} len=${o.len} ${o.err}`);
    for (const [t, h] of o.hits) console.log(`   ${t} :: ${h}`);
  }
})();
