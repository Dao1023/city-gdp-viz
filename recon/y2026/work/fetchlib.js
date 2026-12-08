// Shared fetch + html-to-text helpers
const https = require('https');
const http = require('http');
const zlib = require('zlib');

function dec(buf, ct) {
  let cs = 'utf-8';
  const m = /charset=([\w-]+)/i.exec(ct || '');
  if (m) cs = m[1].toLowerCase();
  if (cs === 'gb2312' || cs === 'gbk' || cs === 'gb18030') cs = 'gbk';
  try { return new TextDecoder(cs).decode(buf); } catch (e) { return new TextDecoder('utf-8').decode(buf); }
}

function get(url, timeout = 20000, redirects = 5) {
  return new Promise((resolve) => {
    const lib = url.startsWith('https') ? https : http;
    let req;
    try {
      req = lib.get(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/json,*/*',
          'Accept-Language': 'zh-CN,zh;q=0.9',
          'Referer': new URL(url).origin + '/',
        },
        rejectUnauthorized: false,
        timeout,
      }, (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
          res.resume();
          return resolve(get(new URL(res.headers.location, url).href, timeout, redirects - 1));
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
          resolve({ status: res.statusCode, url, ct: res.headers['content-type'] || '', buf, text: dec(buf, res.headers['content-type']) });
        });
      });
    } catch (e) { return resolve({ status: 0, url, err: e.message, text: '', buf: Buffer.alloc(0) }); }
    req.on('error', (e) => resolve({ status: 0, url, err: e.message, text: '', buf: Buffer.alloc(0) }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, url, err: 'timeout', text: '', buf: Buffer.alloc(0) }); });
  });
}

function toText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(tr|p|div|h\d|li|table)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, '\t')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/[ \t\u3000]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

// extract tables as arrays of rows
function tables(html) {
  const out = [];
  for (const tm of html.matchAll(/<table[\s\S]*?<\/table>/gi)) {
    const rows = [];
    for (const rm of tm[0].matchAll(/<tr[\s\S]*?<\/tr>/gi)) {
      const cells = [];
      for (const cm of rm[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)) {
        cells.push(cm[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim());
      }
      if (cells.length) rows.push(cells);
    }
    if (rows.length) out.push(rows);
  }
  return out;
}

module.exports = { get, toText, tables, dec };
