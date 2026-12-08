const fs=require('fs');
const cities=JSON.parse(fs.readFileSync('cache/cities.json','utf8'));
const provs=JSON.parse(fs.readFileSync('cache/datav/provinces.json','utf8'));
const pref=JSON.parse(fs.readFileSync('cache/datav/prefectures.json','utf8'));

const ZW=/[\u200b\u200c\u200d\uFEFF\u00a0\s]/g;
const eth=['土家族','苗族','藏族','羌族','彝族','布依族','侗族','哈尼族','壮族','傣族','白族','景颇族','傈僳族','回族','蒙古族','朝鲜族','柯尔克孜族','哈萨克族','蒙古','朝鲜','柯尔克孜','哈萨克','维吾尔','塔吉克'];
function norm(s){
  s=String(s).replace(ZW,'');
  s=s.replace(/自治州$/,'').replace(/自治区$/,'');
  // strip ethnic tokens repeatedly
  let changed=true;
  while(changed){changed=false;for(const e of eth){if(s.endsWith(e)&&s.length>e.length){s=s.slice(0,-e.length);changed=true;}}}
  s=s.replace(/(市|地区|盟|林区|特别行政区)$/,'');
  return s.trim();
}
const provMap={'北京':'北京','天津':'天津','上海':'上海','重庆':'重庆','内蒙古':'内蒙古','广西':'广西','西藏':'西藏','宁夏':'宁夏','新疆':'新疆'};

// build DataV index: provinceName(normalized) -> entities
function provNorm(n){return n.replace(/(省|市|自治区|壮族|回族|维吾尔|特别行政区)/g,'');}
const dvIndex={};
for(const p of provs){ if(['710000','810000','820000','100000_JD'].includes(p.adcode))continue; dvIndex[p.adcode]={prov:p.name, pn:provNorm(p.name), ents:[]}; }
// municipality itself as one ent
for(const ad of ['110000','120000','310000','500000']){
  const p=provs.find(x=>x.adcode===ad);
  dvIndex[ad].ents.push({adcode:ad,name:p.name,norm:norm(p.name),level:'province'});
}
for(const [pc,v] of Object.entries(pref)){
  if(!dvIndex[pc])continue;
  for(const c of v.children){
    if(c.level!=='city')continue; // skip districts/counties
    dvIndex[pc].ents.push({adcode:c.adcode,name:c.name,norm:norm(c.name),level:c.level,center:c.center});
  }
}
// map CEIC prov name -> dvIndex key
const provKey={};
for(const [ad,v] of Object.entries(dvIndex)){ provKey[v.pn]=ad; provKey[v.prov.replace(/(省|市|自治区)$/,'')]=ad; }
provKey['内蒙古']='150000'; provKey['广西']='450000'; provKey['西藏']='540000'; provKey['宁夏']='640000'; provKey['新疆']='650000';
provKey['北京']='110000'; provKey['天津']='120000'; provKey['上海']='310000'; provKey['重庆']='500000';

const results=[];
const MANUAL={
  '巢湖':{note:'2011 撤销，辖区分属合肥/芜湖/马鞍山'},'莱芜':{note:'2019 并入济南'},
  '公主岭':{note:'2020 划归长春'},'简阳':{note:'2016 划归成都'},'儋州':{note:'2015 升格地级市'},
};
for(const full of cities.names){
  const parts=full.split(':');
  const provName=parts.length>=3?parts[1]:parts[1];
  const cityName=parts.length>=3?parts[2]:parts[1];
  const pc=provKey[provName];
  let match=null;
  if(!pc){ results.push({full,provName,cityName,status:'NO_PROVINCE'}); continue; }
  const bucket=dvIndex[pc].ents;
  const n=norm(cityName);
  match=bucket.find(e=>e.norm===n);
  if(!match) match=bucket.find(e=>e.norm.replace(/[市县区]$/,'')===n);
  if(match) results.push({full,provName,cityName,norm:n,status:'OK',adcode:match.adcode,dvName:match.name,level:match.level});
  else results.push({full,provName,cityName,norm:n,status:'MISS',prov:pc,manual:MANUAL[cityName]||null});
}
const ok=results.filter(r=>r.status==='OK');
const miss=results.filter(r=>r.status!=='OK');
console.log('TOTAL',results.length,'OK',ok.length,'MISS',miss.length, 'rate',(ok.length/results.length*100).toFixed(1)+'%');
console.log('MISS LIST:', miss.map(m=>m.provName+'/'+m.cityName).join(', '));
// also which Entities unmatched in DataV (prefecture-level in DataV but not CEIC)
const ceicSet=new Set(ok.map(r=>r.adcode));
const dvUnmatched=[];
for(const [pc,v] of Object.entries(dvIndex)) for(const e of v.ents) if(!ceicSet.has(e.adcode)) dvUnmatched.push(v.prov+'/'+e.name+'('+e.adcode+')');
console.log('DATAV ENTITIES WITHOUT CEIC:',dvUnmatched.length);
console.log(dvUnmatched.join(', '));
fs.writeFileSync('cache/match.json',JSON.stringify({results,dvUnmatched},null,1));
