// 逐城抓取统计公报：探测站点 -> 找公报列表 -> 抓 2025/2024 公报 -> 抽取 GDP
const fs = require('fs');
const path = require('path');
const { get, strip, around } = require('./fetch.js');

const WORK = path.join(__dirname, '..', 'work');
fs.mkdirSync(WORK, { recursive: true });

const CITIES = require('./cities.json');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function anchors(html, base) {
  const out = [];
  const re = /<a[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]{0,120}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    let href = m[1];
    const text = strip(m[2]).replace(/\s+/g, '');
    if (!href || /^javascript|^#/.test(href)) continue;
    try { href = new URL(href, base).toString(); } catch { continue; }
    out.push({ href, text });
  }
  return out;
}

async function tryHosts(hosts) {
  for (const h of hosts) {
    try {
      const r = await get(h, { timeout: 12000 });
      if (r.status === 200 && r.buf.length > 2000) return { host: h, ...r };
    } catch {}
  }
  return null;
}

// 在列表页里找"XX年国民经济和社会发展统计公报"链接；也能识别栏目页
function findBulletinLinks(html, base) {
  const as = anchors(html, base);
  const picks = [];
  for (const a of as) {
    const t = a.text;
    if (/国民经济和社会发展统计公报/.test(t) || /统计公报/.test(t)) {
      const y = (t.match(/(20\d{2})\s*年/) || [])[1];
      picks.push({ href: a.href, text: t, year: y ? +y : null });
    }
  }
  return picks;
}

async function crawlCity(c) {
  const res = { n: c.n, prov: c.prov, tried: [], bulletins: {} };
  const hit = await tryHosts(c.hosts);
  if (!hit) { res.status = 'no-host'; return res; }
  res.host = hit.host;
  res.status = 'host-ok';

  // 站内候选栏目：先从首页找链接，再顺着"统计公报/统计信息/统计数据"栏目走一层
  const queue = [{ url: hit.host, depth: 0 }];
  const seen = new Set();
  const found = [];
  while (queue.length) {
    const { url, depth } = queue.shift();
    if (seen.has(url) || seen.size > 12) continue;
    seen.add(url);
    let page;
    try { page = await get(url, { timeout: 12000 }); } catch { continue; }
    if (page.status !== 200) continue;
    const picks = findBulletinLinks(page.text, url);
    for (const p of picks) {
      if (p.year) found.push(p);
    }
    if (depth < 2) {
      for (const a of anchors(page.text, url)) {
        if (/统计公报|统计信息|统计数据|公报/.test(a.text) && !/国民经济/.test(a.text)) {
          queue.push({ url: a.href, depth: depth + 1 });
        }
      }
    }
  }
  res.tried = [...seen];
  // 去重，按年份保留
  const byYear = {};
  for (const f of found) {
    if (!byYear[f.year]) byYear[f.year] = f;
  }
  res.availableYears = Object.keys(byYear).map(Number).sort((a, b) => b - a);

  for (const y of c.years) {
    const f = byYear[y];
    if (!f) { res.bulletins[y] = { ok: false, reason: 'no-list-link' }; continue; }
    try {
      const r = await get(f.href, { timeout: 15000 });
      const body = strip(r.text);
      res.bulletins[y] = { ok: true, url: r.url || f.href, title: f.text, len: body.length, text: body.slice(0, 20000) };
    } catch (e) {
      res.bulletins[y] = { ok: false, reason: 'fetch-fail ' + e.message, url: f.href };
    }
  }
  return res;
}

(async () => {
  const only = process.argv.slice(2);
  const todo = only.length ? CITIES.filter((c) => only.includes(c.n)) : CITIES;
  for (const c of todo) {
    process.stdout.write(`>>> ${c.n} ... `);
    const r = await crawlCity(c);
    fs.writeFileSync(path.join(WORK, `${c.n}.json`), JSON.stringify(r, null, 1));
    const got = Object.entries(r.bulletins || {})
      .map(([y, b]) => `${y}:${b.ok ? b.len + 'B' : b.reason}`)
      .join(' ');
    console.log(`${r.status} host=${r.host || '-'} years=${(r.availableYears || []).join(',')} | ${got}`);
  }
})();
