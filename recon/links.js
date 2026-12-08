const [url, filter='年鉴|统计公报|数据'] = process.argv.slice(2);
(async()=>{
  const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0','Referer':new URL(url).origin+'/'}});
  const buf=Buffer.from(await r.arrayBuffer());
  let txt=buf.toString('utf8');
  // try gbk if garbled
  if(/charset=["']?(gb2312|gbk|gb18030)/i.test(txt.slice(0,2000))){
    try{ txt=new TextDecoder('gb18030').decode(buf);}catch(e){}
  }
  const re=/<a[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const out=[]; let m;
  while((m=re.exec(txt))){
    const t=m[2].replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
    if(new RegExp(filter).test(t)&&t.length<60) out.push(t+' => '+new URL(m[1],url).href);
  }
  console.log(`\n### ${url} (${r.status}) ${out.length} hits`);
  console.log([...new Set(out)].slice(0,25).join('\n'));
})();
