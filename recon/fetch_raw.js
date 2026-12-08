const fs = require('fs');
const path = process.argv[2];
const out = process.argv[3];
const enc = path.split('/').map(encodeURIComponent).join('/');
const url = `https://raw.githubusercontent.com/vegetarianwolf/dachuang/HEAD/${enc}`;
(async () => {
  const r = await fetch(url, { headers: { 'User-Agent': 'recon/1.0' } });
  console.log('status', r.status, 'len', r.headers.get('content-length'));
  if (!r.ok) { console.log(await r.text().then(t=>t.slice(0,300))); process.exit(1); }
  const buf = Buffer.from(await r.arrayBuffer());
  fs.writeFileSync(out, buf);
  console.log('saved', out, buf.length, 'bytes');
})();
