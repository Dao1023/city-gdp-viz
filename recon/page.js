const [url]=process.argv.slice(2);
(async()=>{
  const r=await fetch(url,{headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0'}});
  const buf=Buffer.from(await r.arrayBuffer());
  let txt=buf.toString('utf8');
  if(!/[\u4e00-\u9fff]/.test(txt) || /charset=["']?(gb2312|gbk|gb18030)/i.test(txt.slice(0,3000))){
    try{ txt=new TextDecoder('gb18030').decode(buf);}catch(e){}
  }
  console.log('STATUS',r.status,'BYTES',buf.length,'CT',r.headers.get('content-type'));
  console.log(txt.replace(/<script[\s\S]*?<\/script>/gi,'').replace(/\s+/g,' ').slice(0,2500));
})();
