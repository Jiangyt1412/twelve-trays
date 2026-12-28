// # 所有运行资源在构建时内联。无时间戳，无在线依赖，重复构建得到相同字节。
const fs = require('node:fs');
const path = require('node:path');
const source = name => path.join(__dirname,'src',name);
const read = name => fs.readFileSync(source(name), 'utf8').trim();
const sounds = Object.fromEntries(['tap','snap','bell'].map(name =>
  [name, fs.readFileSync(source('sounds/'+name+'.wav')).toString('base64')]));
const html = read('index.html').replace(/@@([\w.]+)@@/g, (_, name) => {
  if (name === 'favicon') return encodeURIComponent(read('shop.svg'));
  if (name === 'sounds') return JSON.stringify(sounds);
  return read(name);
});
if (html.includes('@@')) throw new Error('仍有未填入的资源');
const docs = path.join(__dirname, 'docs');
fs.mkdirSync(docs, {recursive:true});
fs.writeFileSync(path.join(docs,'index.html'), html + '\n');
fs.writeFileSync(path.join(docs,'.nojekyll'), '');
console.log('已构建 docs/index.html 和 docs/.nojekyll');
