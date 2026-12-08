const fs=require('fs');
function parse(line){const o=[];let c='',q=false;for(let i=0;i<line.length;i++){const ch=line[i];if(q){if(ch==='"'){if(line[i+1]==='"'){c+='"';i++;}else q=false;}else c+=ch;}else{if(ch==='"')q=true;else if(ch===','){o.push(c);c='';}else c+=ch;}}o.push(c);return o;}
for(const f of ['cache/pop.csv','cache/人均GDP.csv']){
 try{const t=fs.readFileSync(f,'utf8').replace(/^\uFEFF/,'');const rows=t.split(/\r?\n/).filter(l=>l.trim()).map(parse);
 const hdr=rows[0];const names=hdr.slice(1);const years=[];const cov={};
 for(const r of rows) if(/^\d{4}$/.test(r[0])) years.push(+r[0]);
 for(const y of [2010,2015,2020,2024]){let c=0;for(const r of rows){if(r[0]===''+y){for(let i=1;i<hdr.length;i++) if(r[i]&&!isNaN(+r[i])) c++;}}
 cov[y]=c;}
 console.log(f,'rows',rows.length,'years',Math.min(...years),'-',Math.max(...years),'cols',names.length,'cov',JSON.stringify(cov));
 console.log('  样例列:',names.slice(0,3).join(' | '));
 }catch(e){console.log(f,'ERR',e.message);}
}
