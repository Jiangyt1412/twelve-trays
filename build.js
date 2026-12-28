// # 所有运行资源在构建时内联。无时间戳，无在线依赖，重复构建得到相同字节。
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, 'src', name), 'utf8').trim();
const html = read('index.html').replace(/@@([\w.]+)@@/g, (_, name) =>
  name === 'favicon' ? encodeURIComponent(read('shop.svg')) : read(name));
if (html.includes('@@')) throw new Error('仍有未填入的资源');
const docs = path.join(__dirname, 'docs');
fs.mkdirSync(docs, {recursive:true});
fs.writeFileSync(path.join(docs,'index.html'), html + '\n');
fs.writeFileSync(path.join(docs,'.nojekyll'), '');
console.log('已构建 docs/index.html 和 docs/.nojekyll');
