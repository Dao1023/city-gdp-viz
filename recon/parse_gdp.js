const fs=require('fs');
const t=fs.readFileSync('cache/地级市总GDP.csv','utf8').replace(/^\uFEFF/,'');
const lines=t.split(/\r?\n/).filter(l=>l.length);
function parse(line){const o=[];let c='',q=false;for(let i=0;i<line.length;i++){const ch=line[i];if(q){if(ch==='"'){if(line[i+1]==='"'){c+='"';i++;}else q=false;}else c+=ch;}else{if(ch==='"')q=true;else if(ch===','){o.push(c);c='';}else c+=ch;}}o.push(c);return o;}
const rows=lines.map(parse);
const names=rows[0].slice(1);
const data={};
for(const r of rows){
  const k=r[0];
  if(/^\d{4}$/.test(k)){
    names.forEach((n,i)=>{const v=r[i+1]; if(v!==undefined&&v!==''&&!isNaN(+v)){(data[n]=data[n]||{})[+k]=+v;}});
  }
}
fs.writeFileSync('cache/gdp.json',JSON.stringify({names,data}));
// coverage
const years=[];
for(let y=1990;y<=2025;y++){let c=0;for(const n of names) if(data[n]&&data[n][y]!==undefined) c++; years.push([y,c]);}
console.log(years.map(([y,c])=>y+':'+c).join(' '));
// growth outliers
let obs=0,out=0;
for(const n of names){const s=data[n];if(!s)continue;for(let y=1991;y<=2025;y++){if(s[y]&&s[y-1]){obs++;const g=s[y]/s[y-1]-1;if(Math.abs(g)>0.6)out++;}}}
console.log('obs',obs,'outliers |g|>60%',out,(out/obs*100).toFixed(2)+'%');
