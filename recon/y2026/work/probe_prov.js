// Probe 31 provincial stats bureau homepages; print candidate nav links.
const https = require('https');
const http = require('http');
const zlib = require('zlib');

const PROV = [
  ['北京','https://tjj.beijing.gov.cn/'],
  ['天津','https://stats.tj.gov.cn/'],
  ['河北','https://tjj.hebei.gov.cn/'],
  ['山西','https://tjj.shanxi.gov.cn/'],
  ['内蒙古','https://tj.nmg.gov.cn/'],
  ['辽宁','https://tjj.ln.gov.cn/'],
  ['吉林','http://tjj.jl.gov.cn/'],
  ['黑龙江','https://tjj.hlj.gov.cn/'],
  ['上海','https://tjj.sh.gov.cn/'],
  ['江苏','http://tj.jiangsu.gov.cn/'],
  ['浙江','https://tjj.zj.gov.cn/'],
  ['安徽','https://tjj.ah.gov.cn/'],
  ['福建','https://tjj.fujian.gov.cn/'],
  ['江西','http://tjj.jiangxi.gov.cn/'],
  ['山东','http://tjj.shandong.gov.cn/'],
  ['河南','https://tjj.henan.gov.cn/'],
  ['湖北','https://tjj.hubei.gov.cn/'],
  ['湖南','https://tjj.hunan.gov.cn/'],
  ['广东','https://stats.gd.gov.cn/'],
  ['广西','https://tjj.gxzf.gov.cn/'],
  ['海南','https://stats.hainan.gov.cn/'],
  ['重庆','https://tjj.cq.gov.cn/'],
  ['四川','https://tjj.sc.gov.cn/'],
  ['贵州','https://stjj.guizhou.gov.cn/'],
  ['云南','https://stats.yn.gov.cn/'],
  ['西藏','http://tjj.xizang.gov.cn/'],
  ['陕西','https://tjj.shaanxi.gov.cn/'],
  ['甘肃','https://tjj.gansu.gov.cn/'],
  ['青海','http://tjj.qinghai.gov.cn/'],
  ['宁夏','https://nxtj.gov.cn/'],
  ['新疆','https://tjj.xinjiang.gov.cn/'],
];

function dec(buf, ct) {
  let cs = 'utf-8';
  const m = /charset=([\w-]+)/i.exec(ct || '');
  if (m) cs = m[1].toLowerCase();
  if (cs === 'gb2312' || cs === 'gbk' || cs === 'gb18030') cs = 'gbk';
  try { return new TextDecoder(cs).decode(buf); } catch (e) { return new TextDecoder('utf-8').decode(buf); }
}

function get(url, timeout = 15000, redirects = 4) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
      rejectUnauthorized: false,
      timeout,
    }, (res) => {
      if ([301,302,303,307,308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        const nu = new URL(res.headers.location, url).href;
        return resolve(get(nu, timeout, redirects - 1));
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        const enc = (res.headers['content-encoding'] || '').toLowerCase();
        try {
          if (enc === 'gzip') buf = zlib.gunzipSync(buf);
          else if (enc === 'deflate') buf = zlib.inflateSync(buf);
          else if (enc === 'br') buf = zlib.brotliDecompressSync(buf);
        } catch (e) {}
        resolve({ status: res.statusCode, url, headers: res.headers, text: dec(buf, res.headers['content-type']) });
      });
    });
    req.on('error', (e) => resolve({ status: 0, url, err: e.message, text: '' }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, url, err: 'timeout', text: '' }); });
  });
}

(async () => {
  const out = [];
  const chunk = 8;
  for (let i = 0; i < PROV.length; i += chunk) {
    const part = PROV.slice(i, i + chunk);
    const rs = await Promise.all(part.map(([name, u]) => get(u).then(r => ({ name, u, ...r }))));
    for (const r of rs) {
      const links = [];
      if (r.text) {
        for (const m of r.text.matchAll(/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]{0,80}?)<\/a>/gi)) {
          const t = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, '');
          if (/统计月报|月度数据|统计数据|数据发布|统计信息|进度数据|经济数据|月报|分市|统计快报|运行情况/.test(t)) {
            links.push([t.slice(0, 24), new URL(m[1], r.url).href]);
          }
        }
      }
      out.push({ name: r.name, u: r.u, status: r.status, err: r.err || '', len: r.text.length, links: links.slice(0, 25) });
    }
    process.stderr.write('.');
  }
  require('fs').writeFileSync('prov_probe.json', JSON.stringify(out, null, 1));
  for (const o of out) {
    console.log(`\n### ${o.name} ${o.status} len=${o.len} ${o.err}`);
    for (const [t, h] of o.links) console.log(`  ${t}  ${h}`);
  }
})();
