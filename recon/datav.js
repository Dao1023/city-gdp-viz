const fs = require('fs');
const outDir = 'cache/datav';
fs.mkdirSync(outDir, { recursive: true });
async function fetchJson(url){
  const r = await fetch(url, { headers: { 'User-Agent': 'recon/1.0' } });
  if(!r.ok) return {url, status:r.status};
  return {url, status:r.status, json: await r.json()};
}
(async()=>{
  const provs = await fetchJson('https://geo.datav.aliyun.com/areas_v3/bound/100000_full.json');
  if(!provs.json){ console.log('country fail', provs.status); process.exit(1); }
  const list = provs.json.features.map(f=>({adcode:String(f.properties.adcode), name:f.properties.name, center:f.properties.center}));
  fs.writeFileSync(outDir+'/provinces.json', JSON.stringify(list,null,1));
  console.log('provinces', list.length, list.map(p=>p.adcode+' '+p.name).join(' | '));
})();
