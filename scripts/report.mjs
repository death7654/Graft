const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
export function report(changes,path,rev='HEAD'){
  const added=changes.filter(c=>c.side==='added').length;
  return '<!doctype html><meta charset=utf-8><meta name="viewport" content="width=device-width">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src &apos;none&apos;; style-src &apos;unsafe-inline&apos;">'+
    '<title>Graft block review</title><style>body{font:16px/1.6 system-ui;margin:6vh auto;max-width:60rem;padding:1rem;color:#243347}'+
    'small{color:#586577}h1{font-size:1.4rem;overflow-wrap:anywhere}div{padding:.5rem;margin:.2rem 0;white-space:pre-wrap;overflow-wrap:anywhere;border-radius:.4rem}'+
    '.added{background:#e0f6ec;color:#12583c}.removed{background:#ffebea;color:#822426}</style>'+
    '<small>GRAFT / BLOCK REVIEW</small><h1>'+escape(path)+'</h1><p>'+escape(rev)+' to working tree &middot; '+added+' added &middot; '+(changes.length-added)+' removed</p>'+
    changes.map(c=>'<div class="'+(c.side==='added'?'added">+ ':'removed">- ')+'  '.repeat(Math.min(c.depth,40))+escape(c.text)+'</div>').join('\n')+
    '<p><small>Compares block explanations. Review the original Git diff for source details.</small></p>';
}
