const { get, toText } = require('./fetchlib');
const P = [
  ['山西', 'https://tjj.shanxi.gov.cn/tjsj/sjjd/202610/t20261023_10243173.shtml'],
  ['浙江', 'https://tjj.zj.gov.cn/col/col1229129213/art/2026/art_536be78011a0456d960cd40a319bcef6.html'],
  ['贵州', 'http://stjj.guizhou.gov.cn/tjsj/tjfbyjd/202610/t20261027_91041453.html'],
  ['湖北', 'http://tjj.hubei.gov.cn/tjsj/tjfx/qstjfx/202610/t20261022_6038187.shtml'],
  ['河南', 'http://tjj.henan.gov.cn/2026/10-21/3439171.html'],
  ['云南', 'https://stats.yn.gov.cn/zwgk/zfxxgk/fdzdgknr/tjsj/sjfb/202611/t20261106_4381310.html'],
  ['广西', 'http://tjj.gxzf.gov.cn/tjsj/xwfb/tjxx_sjfb/t28256877.shtml'],
  ['上海', 'https://tjj.sh.gov.cn/tjxw/20261021/9b4d5e5607ca4d3aac0037f386800320.html'],
  ['广东', 'http://stats.gd.gov.cn/tjzl/sjjd/content/post_4970327.html'],
  ['内蒙古', 'https://tj.nmg.gov.cn/tjyw/fbyjd_11654/202610/t20261022_2968103.html'],
  ['福建', 'https://tjj.fujian.gov.cn/xxgk/jdsj/202610/t20261022_7239393.htm'],
  ['吉林', 'https://tjj.jl.gov.cn/tjsj/qwfb/202610/t20261023_3681935.html'],
  ['安徽', 'https://tjj.ah.gov.cn/ssah/qwfbjd/tjsj/index.html'],
];
(async () => {
  const out = [];
  for (const [n, u] of P) {
    const r = await get(u);
    const t = toText(r.text).replace(/\s+/g, '');
    const cands = [];
    for (const m of t.matchAll(/生产总值[^。，]{0,40}?([\d]{3,7}(?:\.[\d]{1,4})?)亿元/g)) cands.push([m[1], t.slice(Math.max(0, m.index - 40), m.index + m[0].length + 60)]);
    const g = t.match(/同比增长([\-\d.]+)%/);
    const pub = (toText(r.text).match(/(20\d\d-\d\d-\d\d)/) || [])[1] || '';
    out.push({ n, u, status: r.status, len: t.length, pub, cands: cands.slice(0, 3), g: g && g[1] });
    console.log(`\n### ${n} ${r.status} len=${t.length} pub=${pub}`);
    for (const [v, c] of cands.slice(0, 2)) console.log('   ', v, '|', c.slice(0, 140));
    console.log('    growth', g && g[1]);
  }
  require('fs').writeFileSync('prov_q3.json', JSON.stringify(out, null, 1));
})();
