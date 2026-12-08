const targets = process.argv.slice(2);
(async()=>{
  for(const t of targets){
    const [name,url]=t.split('|');
    try{
      const ctl=new AbortController(); const to=setTimeout(()=>ctl.abort(),25000);
      const r=await fetch(url,{signal:ctl.signal,headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36','Accept':'*/*','Referer':new URL(url).origin+'/'}});
      clearTimeout(to);
      const b=Buffer.from(await r.arrayBuffer());
      const txt=b.toString('utf8');
      console.log(`\n=== ${name} ${r.status} ${b.length}B ${r.headers.get('content-type')}`);
      console.log(txt.slice(0,400).replace(/\s+/g,' '));
      require('fs').writeFileSync('cache/probe_'+name.replace(/[^\w]/g,'_')+'.txt', txt);
    }catch(e){ console.log(`\n=== ${name} ERROR ${e.name}: ${e.message}`); }
  }
})();
