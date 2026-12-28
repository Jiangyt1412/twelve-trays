// # 对交付文件本身做检查，防止旧版存档逻辑或外部资源混入单文件。
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const html = fs.readFileSync(path.join(__dirname,'../docs/index.html'),'utf8');

test('交付的独立网页不含存档调用、联网加载或回放操作串',()=>{
  assert.doesNotMatch(html,/\b(?:localStorage|sessionStorage|indexedDB|XMLHttpRequest|WebSocket|fetch)\b|document\.cookie/);
  assert.doesNotMatch(html,/(?:href|src)\s*=\s*["'](?:https?:|\/\/)|<script[^>]+src=|@@\w+@@/);
  assert.doesNotMatch(html,/6>12 8>6|自动保存|存档|导出进度/);
  assert.match(html,/游戏音效/);
  assert.match(html,/翻牌/);
});

test('三段内联音效与源文件一致，均为有声、无削波的单声道 PCM',()=>{
  const tracks = JSON.parse(html.match(/const soundData = (\{[^\n]+\});/)[1]);
  assert.deepEqual(Object.keys(tracks),['tap','snap','bell']);
  for (const [name,encoded] of Object.entries(tracks)) {
    const bytes = Buffer.from(encoded,'base64');
    assert.deepEqual(bytes,fs.readFileSync(path.join(__dirname,'../src/sounds',name+'.wav')));
    assert.equal(bytes.toString('ascii',0,4),'RIFF');
    assert.equal(bytes.toString('ascii',8,12),'WAVE');
    assert.equal(bytes.readUInt16LE(20),1);
    assert.equal(bytes.readUInt16LE(22),1);
    assert.equal(bytes.readUInt32LE(24),24000);
    assert.equal(bytes.readUInt16LE(34),16);
    assert.equal(bytes.readUInt32LE(40),bytes.length-44);
    let peak = 0;
    for(let i=44;i<bytes.length;i+=2) peak = Math.max(peak, Math.abs(bytes.readInt16LE(i)));
    assert.ok(peak>1000 && peak<32767);
  }
});
