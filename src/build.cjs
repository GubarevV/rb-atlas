/* Public-site build. No working database or review history is read. */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {mathjax}=require('mathjax-full/js/mathjax.js');
const {TeX}=require('mathjax-full/js/input/tex.js');
const {CHTML}=require('mathjax-full/js/output/chtml.js');
const {liteAdaptor}=require('mathjax-full/js/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler}=require('mathjax-full/js/handlers/html.js');
const {AllPackages}=require('mathjax-full/js/input/tex/AllPackages.js');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const manifest=JSON.parse(read('manifest.json'));
const locales={};
for(const lang of manifest.languages){
  const file='data/'+lang+'.json', data=read(file);
  if(crypto.createHash('sha256').update(data).digest('hex')!==manifest.sha256[file])throw Error('Checksum mismatch: '+file);
  locales[lang]=JSON.parse(data);
  if(locales[lang].language!==lang)throw Error('Invalid language: '+lang);
}
const ru=locales.ru;
if(!ru||ru.records.length!==manifest.cards||Object.keys(ru.bibliography).length!==manifest.bibliography_entries)throw Error('Manifest does not match data');
const ids=new Set(ru.records.map(x=>x.id)), nums=new Set(ru.records.map(x=>String(x.number)));
if(ids.size!==ru.records.length||nums.size!==ru.records.length)throw Error('Duplicate records');
for(const [lang,d] of Object.entries(locales)){
  if(d.records.length!==ru.records.length||d.records.some(x=>!ru.records.some(r=>r.id===x.id&&r.number===x.number)))throw Error('Language record mismatch: '+lang);
  for(const r of d.records){
    for(const k of [...(r.deps||[]),...(r.corollaries||[]),...(r.parent?[r.parent]:[]),...(r.featured_examples||[]).flatMap(x=>x.id?[x.id]:[])])if(!ids.has(k))throw Error('Missing target '+r.id+' -> '+k);
    for(const k of [...(r.refs||[]),...(r.literature||[]).map(x=>x.key),...(r.history_note_ref?[r.history_note_ref.key]:[])])if(!d.bibliography[k])throw Error('Missing bibliography '+k);
  }
}
const adaptor=liteAdaptor();RegisterHTMLHandler(adaptor);
const tex=new TeX({packages:AllPackages.filter(p=>!['noundefined','autoload','require','physics','colorv2'].includes(p)),tags:'none'});
const chtml=new CHTML({fontURL:'https://cdn.jsdelivr.net/npm/mathjax@3.2.1/es5/output/chtml/fonts/woff-v2',adaptiveCSS:true,matchFontHeight:false});
const doc=mathjax.document('',{InputJax:tex,OutputJax:chtml});
const cache=Object.create(null);let count=0;
const pattern=/\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\]|\\begin\{((?:equation|multline|align|alignat|flalign|gather)\*?)\}[\s\S]*?\\end\{\3\}/g;
function compile(s){
  // Reject unprocessed TeX commands or delimiters in the prose outside math.
  const prose=s.replace(pattern, "");
  if(/\\(?:[a-zA-Z]+|[()[\]{}])/.test(prose))throw Error("Unprocessed TeX in text: "+prose.slice(0,800));
  for(const m of s.matchAll(pattern)){
    count++;
    if(Object.hasOwn(cache,m[0]))continue;
    tex.reset();
    const out=adaptor.outerHTML(doc.convert(m[1]??m[2]??m[0],{display:m[1]===undefined,em:20,ex:10,containerWidth:1000}));
    if(/<mjx-merror\b|data-mjx-error=/.test(out))throw Error('TeX error: '+m[0]+' '+out.slice(0,500));
    // Explicit tags are displayed by MathJax. Remove duplicate equation IDs in separate cards.
    cache[m[0]]=out.replace(/\s+id="mjx-eqn:[^"]*"/g,'');
  }
}
function visit(x){if(typeof x==='string')compile(x);else if(Array.isArray(x))x.forEach(visit);else if(x&&typeof x==='object')Object.values(x).forEach(visit);}
Object.values(locales).forEach(visit);
const style=adaptor.textContent(chtml.styleSheet(doc));
const safeJSON=x=>JSON.stringify(x).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
let html=read('src/index.template.html').replace('/* SITE_STYLE */',()=>read('src/site.css')).replace('/* MATH_STYLE */',()=>style).replace('/* DATA */',()=>safeJSON(locales)).replace('/* FORMULAS */',()=>safeJSON(cache)).replace('/* SITE_SCRIPT */',()=>read('src/site.js'));
fs.writeFileSync(path.join(root,'index.html'),html);
console.log(JSON.stringify({cards:ru.records.length,sources:Object.keys(ru.bibliography).length,formulas:count,unique_formulas:Object.keys(cache).length,html_bytes:Buffer.byteLength(html),mathjax:require('mathjax-full/package.json').version}));
