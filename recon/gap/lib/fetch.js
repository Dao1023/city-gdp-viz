// 通用抓取 + 文本化工具。用法: node recon/gap/lib/fetch.js <url> [keyword]
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

async function get(u, opts = {}) {
  const r = await fetch(u, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', 'Accept': '*/*' },
    redirect: 'follow',
    signal: AbortSignal.timeout(opts.timeout || 25000),
  });
  const b = Buffer.from(await r.arrayBuffer());
  let txt = new TextDecoder('utf-8').decode(b);
  let enc = 'utf-8';
  const head = txt.slice(0, 3000);
  if (/charset\s*=\s*["']?(gb2312|gbk|gb18030)/i.test(head)) {
    txt = new TextDecoder('gb18030').decode(b);
    enc = 'gb18030';
  }
  return { status: r.status, url: r.url, buf: b, text: txt, enc };
}

function strip(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h\d|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t\u3000]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n');
}

function around(text, kw, before = 200, after = 400) {
  const out = [];
  let i = -1;
  while ((i = text.indexOf(kw, i + 1)) !== -1) {
    out.push(text.slice(Math.max(0, i - before), i + after));
    if (out.length > 6) break;
  }
  return out;
}

module.exports = { get, strip, around };

if (require.main === module) {
  (async () => {
    const [u, kw] = process.argv.slice(2);
    const r = await get(u);
    const body = strip(r.text);
    console.log(`== ${u} -> ${r.status} ${r.buf.length}B enc=${r.enc} textlen=${body.length}`);
    if (kw) {
      for (const s of around(body, kw, 250, 500)) console.log('---\n' + s.replace(/\n+/g, ' | '));
    } else {
      console.log(body.slice(0, 3000));
    }
  })();
}
