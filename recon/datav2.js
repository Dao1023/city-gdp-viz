const fs = require('fs');
const outDir = 'cache/datav';
const provs = JSON.parse(fs.readFileSync(outDir+'/provinces.json','utf8'));
const skip = new Set(['710000','810000','820000','100000_JD']);
const targets = provs.filter(p=>!skip.has(p.adcode));
const result = {};
let totalBytes = 0;
(async()=>{
  for(const p of targets){
    const url = `https://geo.datav.aliyun.com/areas_v3/bound/${p.adcode}_full.json`;
    const r = await fetch(url, { headers: { 'User-Agent': 'recon/1.0' } });
    if(!r.ok){ console.log('FAIL', p.adcode, p.name, r.status); result[p.adcode]={name:p.name, status:r.status, children:[]}; continue; }
    const buf = Buffer.from(await r.arrayBuffer());
    totalBytes += buf.length;
    let j;
    try { j = JSON.parse(buf.toString('utf8')); } catch(e){ console.log('PARSE FAIL', p.adcode, e.message); continue; }
    const children = (j.features||[]).map(f=>({
      adcode: String(f.properties.adcode),
      name: f.properties.name,
      level: f.properties.level,
      center: f.properties.center,
      parent: f.properties.parent && f.properties.parent.adcode,
      geomType: f.geometry && f.geometry.type,
      coordCount: f.geometry ? (f.geometry.type==='Polygon'? f.geometry.coordinates.reduce((a,c)=>a+c.length,0) : f.geometry.type==='MultiPolygon'? f.geometry.coordinates.reduce((a,p)=>a+p.reduce((b,c)=>b+c.length,0),0) : 0) : 0
    }));
    result[p.adcode] = {name:p.name, status:r.status, bytes:buf.length, children};
    console.log(p.adcode, p.name, buf.length, 'children', children.length);
  }
  fs.writeFileSync(outDir+'/prefectures.json', JSON.stringify(result,null,1));
  console.log('TOTAL BYTES', totalBytes);
})();
