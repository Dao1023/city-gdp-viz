const q=process.argv.slice(2).join(' ');
(async()=>{
  const u='https://www.bing.com/search?setlang=zh-CN&count=15&q='+encodeURIComponent(q);
  const r=await fetch(u,{headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36','Accept-Language':'zh-CN,zh;q=0.9'}});
  const t=await r.text();
  const blocks=t.split(/<li class="b_algo"/).slice(1);
  console.log('## '+q+'  (status '+r.status+', results '+blocks.length+')');
  for(const b of blocks.slice(0,12)){
    const m=b.match(/<h2[^>]*>[\s\S]*?<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if(!m) continue;
    const title=m[2].replace(/<[^>]+>/g,'').replace(/\s+/g,' ').trim();
    const snip=(b.match(/<p[^>]*>([\s\S]*?)<\/p>/)||[])[1]||'';
    console.log('- '+title+'\n  '+m[1]+'\n  '+snip.replace(/<[^>]+>/g,'').replace(/\s+/g,' ').slice(0,160));
  }
})();
