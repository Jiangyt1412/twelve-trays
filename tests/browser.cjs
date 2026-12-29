// # 通过真实 DOM 点击操作，不导入预制局面，也不读取页面内部的暗牌。
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const playwright = require('playwright');
const Engine = require('../src/engine.js');
const Deals = require('../src/deals.js');
const {route, resolve} = require('./reference.js');

const place = pos => '.place[data-pos="' + pos + '"]';
const click = (page, pos) => page.locator(place(pos)).click();
const escape = page => page.keyboard.press('Escape');
const newReference = () => Engine.create(Deals.reference);

async function layout(page) {
  for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({width, height});
    await page.evaluate(() => document.fonts.ready.then(() => true));
    const issues = await page.evaluate(() => {
      const out = [];
      const root = document.scrollingElement;
      if (root.scrollHeight > innerHeight + 1 || root.scrollWidth > innerWidth + 1) out.push('页面溢出');
      const visible = el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= -1 && r.left >= -1 &&
          r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
      };
      for (const node of document.querySelectorAll('header button, .stats, .place, .cell')) {
        if (!visible(node)) out.push(node.id || node.className);
      }
      return out;
    });
    assert.deepEqual(issues, [], width + '×' + height + ' 布局');
    if (width === 1440 && process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT});
  }
  await page.setViewportSize({width: 1440, height: 900});
}

// # 按实际可移动状态比对牌序。撤回后可见但尚未解锁的图案另行核验。
async function board(page) {
  return page.evaluate(() => {
    const read = id => Number(document.getElementById(id).textContent.match(/\d+/)?.[0]);
    const at = i => document.querySelector('.place[data-pos="' + i + '"]');
    const cols = Array.from({length: 12}, (_, i) =>
      Array.from(at(i).querySelectorAll('.cell'), cell =>
        cell.classList.contains('empty') ? '-' : cell.matches('.back,.known') ? '?' :
          cell.dataset.card || '!').join(''));
    const slots = Array.from({length: 6}, (_, i) =>
      at(i + 12).querySelector('[data-card]')?.dataset.card || null);
    return {cols, slots, steps: read('steps'), completed: read('completed'), left: read('left'),
      disabled: document.getElementById('undo').disabled};
  });
}

async function inspectBoard(page, game, label = '参考局') {
  const {state, history} = game;
  const actual = await board(page);
  assert.deepEqual(actual, {
    cols: state.cols.map(c => c.replace(/[a-z]/g, '?').padStart(12, '-')),
    slots: state.slots, steps: state.steps, completed: state.cols.filter(Engine.complete).length,
    left: history.length, disabled: history.length === 0
  }, label);
  const hidden = actual.cols.join('').match(/\?/g)?.length ?? 0;
  assert.equal(actual.steps, 108 - hidden, '计步与解锁数量相同');
}

async function opening(page) {
  await page.waitForSelector(place(0));
  const start = await board(page);
  for (const col of start.cols) assert.match(col, /^-[A-J]\?{8}X\?$/);
  assert.deepEqual(start.slots, Array(6).fill(null));
  assert.deepEqual([start.steps, start.completed, start.left, start.disabled], [0, 0, 0, true]);
  const backs = page.locator('.place .cell.back');
  assert.equal(await backs.count(), 108);
  assert(await backs.evaluateAll(nodes => nodes.every(node => !node.hasAttribute('data-card') &&
    !/小草|小羊|奶酪|草莓|南瓜|牛奶|薯条|大葱|葡萄|蓝莓|炸弹/.test(
      [node, ...node.querySelectorAll('[aria-label],[title],title')].map(n =>
        [n.getAttribute('aria-label'), n.getAttribute('title'), n.textContent].join(' ')).join(' ')))));
  const icons = await page.locator('.place .cell[data-card]').evaluateAll(nodes =>
    nodes.filter(n => [...n.querySelectorAll('svg')].some(svg => {
      const b = svg.getBBox();
      return b.width > 0 && b.height > 0;
    })).length);
  assert.equal(icons, 24, '所有明牌图标可绘制');
  return start;
}

// # 这里等待动画结束以检查静态布局，触控测试另外覆盖不间断的连续输入。
async function move(page, from, to, count = 1) {
  await click(page, from);
  const preview = page.locator(place(to) + '.target .preview');
  assert.equal(Number((await preview.textContent()).match(/\d+/)?.[0]), count, '落点张数');
  await click(page, to);
  await page.locator('.flying').first().waitFor({state:'detached'});
  assert.equal(await page.locator('.place.selected').count(),0,'搬牌后不可重复选中落点或道具区');
}

async function settings(page, first = false) {
  await page.click('#settings');
  assert.equal(await page.locator('#export, #importFile, #record').count(), 0, '无存档和历史记录界面');
  const sound = page.locator('#sound');
  if (first) {
    assert(await sound.isChecked(), '默认开启音效');
    await sound.uncheck();
    await escape(page);
    await page.click('#settings');
    assert(!await sound.isChecked(), '同一页面内可以静音');
    await sound.check();
    assert(await sound.isChecked(), '重新开启音效');
  }
  const reduce = page.locator('#reduce');
  if (!await reduce.isChecked()) await reduce.check();
  assert(await reduce.isChecked());
  await escape(page);
}

async function reference(page, confirm = false) {
  await page.click('#settings');
  await page.click('#reference');
  if (confirm) await page.click('#confirm');
  await inspectBoard(page, newReference());
}

// # 用过撤回后重玩应清空翻牌记录，重新积累可撤步数。
async function restart(page) {
  await page.click('#restart');
  if (await page.locator('#confirm').isVisible()) await page.click('#confirm');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
}

// # 按钮、快捷键和无路弹窗中的撤回均立即回退一次翻牌。
async function undoOne(page, game, action='#undo') {
  const before = game.state.steps;
  if (action.startsWith('#')) await page.click(action);
  else await page.keyboard.press(action);
  assert.equal(await page.locator('dialog[open]').count(), 0, '撤回不弹出步数选择框');
  assert(Engine.undo(game));
  assert.equal(game.state.steps, before - 1);
  await inspectBoard(page,game,'逐次撤回到第 '+game.state.steps+' 步');
}

// # 逐格断言撤回后只展示此前见过的图案，其余问号不泄露内容。
async function checkKnown(page, expected) {
  const cells = await page.locator('.col .cell').evaluateAll(nodes => nodes.map((node,i)=>({
    i, card:node.dataset.card, known:node.classList.contains('known'), back:node.classList.contains('back')
  })));
  const actual = cells.filter(c=>c.known).map(c=>[c.i,c.card]);
  assert.deepEqual(actual, expected, '撤回后已翻出的牌仍在原位置显示');
  assert(cells.every(c=>!c.back || !c.card && !c.known),'未见过的问号仍隐藏身份');
  assert.equal(cells.filter(c=>c.back).length,108-(await board(page)).steps-expected.length);
}

async function checkSpent(page) {
  const before = await board(page);
  assert.deepEqual([before.left, before.disabled], [0, true]);
  for (const shortcut of ['Control+z','Meta+z']) {
    await page.keyboard.press(shortcut);
    assert.equal(await page.locator('dialog[open]').count(), 0, '机会用完后快捷键无效');
    assert.deepEqual(await board(page), before);
  }
}

// # 全部明牌时，逐张比对牌面，仍按原顺序解锁，不增加步数。
async function allVisible(page,game) {
  await inspectBoard(page,game,'查看明牌不改变牌局');
  assert.equal(await page.locator('.col .cell.back').count(),0);
  const pattern = await page.locator('.col .cell').evaluateAll(nodes =>
    nodes.map(n=>n.classList.contains('empty')?'-':n.dataset.card || '!').join(''));
  assert.equal(pattern,game.state.cols.map(col=>col.toUpperCase().padStart(12,'-')).join(''));
}

// # 随机局不依赖可解性或特定顶牌。任一开局都能从列顶暂存一张。
// # 只在测试上下文里检查浏览器实际解码和播放的音频缓冲，不读取或修改设备音量。
function observeAudio() {
  const prototype = window.AudioBufferSourceNode?.prototype;
  if (!prototype) return;
  const start = prototype.start;
  window.playedEffects = [];
  prototype.start = function(...params) {
    const sound = this.buffer;
    if (sound) {
      const nonzero = sound.getChannelData(0).some(value=>Math.abs(value)>0.001);
      window.playedEffects.push({duration:sound.duration,nonzero});
    }
    return start.apply(this,params);
  };
}

async function soundChecks(page) {
  const played = () => page.evaluate(() => window.playedEffects);
  await page.waitForFunction(()=>window.playedEffects?.length>=4);
  const notes = await played();
  assert(notes.every(note=>note.nonzero),'浏览器解码的音效不能为空');
  assert(notes.some(note=>Math.abs(note.duration-.221)<.005),'播放落牌声');
  assert(notes.some(note=>Math.abs(note.duration-.19)<.005),'播放选牌或翻面声');
  await page.click('#speaker');
  assert.equal(await page.getAttribute('#speaker','aria-pressed'),'false');
  const n = (await played()).length;
  await move(page,2,12);
  await page.click('#undo');
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.equal((await board(page)).steps,0);
  assert.equal((await played()).length,n,'静音后不再播放音效');
  await page.click('#speaker');
  await page.waitForFunction(old=>window.playedEffects.length>old,n);
  assert.equal(await page.getAttribute('#speaker','aria-pressed'),'true');
}

async function randomPlay(page) {
  const original = await opening(page);
  await move(page, 0, 17);
  const first = await board(page);
  assert.equal(first.slots[5], original.cols[0][1]);
  assert.deepEqual([first.steps, first.left], [1, 1]);
  await page.click('#undo');
  assert.equal(await page.locator('dialog[open]').count(),0);
  assert.deepEqual(await board(page), original);
  await checkKnown(page,[[2,first.cols[0][2]]]);
  await click(page, 0);
  await page.locator(place(17)).dblclick({delay:10});
  await page.locator('.flying').first().waitFor({state:'detached'});
  assert.deepEqual(await board(page), {...first, left:0, disabled:true}, '连点落点只结算一次，翻牌不补机会');
  await checkSpent(page);
  await page.click('#reveal');
  assert.equal(await page.locator('.col .cell.back').count(),0);
  await restart(page);
  assert.deepEqual(await opening(page), original, '重玩保持牌序，恢复机会');
  await soundChecks(page);
  await settings(page, true);
  await move(page, 0, 17);
  assert.deepEqual(await board(page), {...first, left:0, disabled:true}, '撤回后再翻开同一张');
  await restart(page);
  assert.deepEqual(await opening(page), original, '重玩保持牌序');
  await move(page, 0, 17);
  assert.deepEqual(await board(page), first);
  await page.click('#new');
  await page.waitForSelector('#confirm');
  await escape(page);
  assert.deepEqual(await board(page), first);
  await page.click('#reveal');
  await page.click('#new');
  await page.click('#confirm');
  const fresh = await opening(page);
  await page.click('#new');
  const another = await opening(page);
  assert(new Set([original, fresh, another].map(g => g.cols.join(''))).size > 1, '新局重新洗牌');
  await move(page, 1, 12);
  await page.click('#settings');
  await page.locator('#sound').uncheck();
  await escape(page);
  await page.reload();
  const reloaded = await opening(page);
  assert.notDeepEqual(reloaded, another, '刷新进入新随机局');
  await settings(page, true);
}

// # 用正式引擎作对照，通过真实点击复现操作，逐次比对翻牌次数和撤回余量。
async function play(page, game, token) {
  const [from, to] = resolve(game.state, token);
  const before = game.state.steps;
  const result = Engine.move(game, from, to);
  assert(result.ok, token);
  assert.equal(game.state.steps, before + Number(result.flipped));
  await move(page, from, to, result.count);
  await inspectBoard(page, game, token);
  return result;
}

// # 换选只更新选中牌与落点，棋盘、槽、翻牌数和撤回机会都应保持原样。
async function switchSelection(page) {
  const trial = newReference();
  async function pick(pos, key) {
    if (key) await page.locator(place(pos)).press(key);
    else await click(page,pos);
    const marks = await page.evaluate(() => {
      const ids = selector => [...document.querySelectorAll(selector)].map(el => +el.dataset.pos);
      return {
        selected: ids('.place.selected'),
        pressed: ids('.place[aria-pressed="true"]'),
        targets: ids('.place.target')
      };
    });
    const targets = Array.from({length:18},(_,i)=>i).filter(i=>
      Engine.plan(trial.state,Engine.sourceFor(trial.state,pos,i),i).ok);
    assert.deepEqual(marks,{selected:[pos],pressed:[pos],targets},'换选后只保留新位置及其合法落点');
    assert(await page.locator('#toast').isHidden(),'不同图案换选不提示叠放错误');
    await inspectBoard(page,trial,'换选不改变牌局');
  }

  // # 直接从小草改选奶酪，再用键盘改选小羊和牛奶，点另一盒牛奶应执行正常叠放。
  await pick(0);
  await pick(2);
  await pick(1,'Enter');
  await pick(5,'Space');
  await click(page,11);
  assert(Engine.move(trial,5,11).ok);
  await inspectBoard(page,trial,'按新选中的牛奶搬牌');

  // # 点牛奶槽后选小羊列，按目标从另一槽自动取回小羊，牛奶仍在原槽。
  await play(page,trial,'12>S');
  await play(page,trial,'2>S');
  for (const pos of [0,12,13,2,12]) await pick(pos);
  await click(page,6);
  assert(Engine.move(trial,13,6).ok);
  assert.deepEqual(trial.state.slots.slice(0,2),['F',null]);
  await inspectBoard(page,trial,'点牛奶槽后按目标取回小羊');
  // # 从未占用的槽位启动自动取回。
  await click(page,17);
  await click(page,11);
  assert(Engine.move(trial,12,11).ok);
  await inspectBoard(page,trial,'点空槽后按目标归还牛奶');
  await restart(page);
}

async function controls(page) {
  await reference(page);
  const trial = newReference();
  await page.click('#help');
  await page.waitForSelector('dialog[open]');
  await escape(page);
  await click(page, 5);
  const legal = await page.locator('.place.target').evaluateAll(nodes => nodes.map(el => +el.dataset.pos));
  assert.deepEqual(legal.sort((a,b) => a - b), [11,12,13,14,15,16,17]);
  await escape(page);
  await click(page, 0);
  await click(page, 0);
  assert.equal(await page.locator('.place.selected').count(), 0);
  await switchSelection(page);
  await inspectBoard(page, trial);

  // # 点暗牌和炸弹都不能越过列顶。
  for (const selector of ['.back', '[data-card="X"]']) {
    const box = await page.locator(place(0) + ' .cell' + selector).first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await inspectBoard(page, trial);
    if (await page.locator('.place.selected').count()) {
      await click(page, 17);
      assert.equal((await board(page)).slots[5], 'A');
      await restart(page);
      await inspectBoard(page, trial);
    }
  }

  // # 第一次翻牌之后取走一张叠放的牛奶，不翻牌、不计步。
  // # 此时撤回应一并恢复暂存、叠牌和刚才翻开的问号。
  for (const shortcut of ['Control+z', 'Meta+z']) {
    const attempt = newReference();
    await play(page, attempt, '6>12');
    assert(!(await play(page, attempt, '12>S')).flipped);
    assert.deepEqual([attempt.state.steps, attempt.history.length], [1, 1]);
    await undoOne(page,attempt,shortcut);
    await checkKnown(page,[[5*12+2,'G']]);
    await checkSpent(page);
    await restart(page);
    await inspectBoard(page, trial);
  }

  // # 两次翻牌之间的纯移动保留在第二次翻牌的撤回点内。
  await play(page, trial, '6>12');
  await play(page, trial, '12>S');
  await play(page, trial, '8>6');
  await play(page, trial, 'SF>12');
  await undoOne(page,trial);
  assert.equal(trial.state.slots[0], 'F');
  assert.equal(trial.history.length,1);
  assert(!(await play(page, trial,'SF>12')).flipped);
  await checkSpent(page);
}

async function undoAndStuck(page) {
  await reference(page, true);
  // # 开局即能开关明牌，第二列顶部连续两只小羊仍只能先搬一只。
  const revealed = newReference();
  await page.click('#reveal');
  await allVisible(page,revealed);
  assert.equal((await play(page,revealed,'2>7')).count,1);
  await allVisible(page,revealed);
  await undoOne(page,revealed);
  await allVisible(page,revealed);
  await page.click('#reveal');
  await checkKnown(page,[[12+2,'B']]);
  await restart(page);
  const trial = newReference();
  for (const token of route.slice(0,13)) await play(page, trial, token);
  const at13 = trial.state.cols.map(col=>col.padStart(12,'-')).join('');
  for (const [i,action] of ['Control+z','#undo','Meta+z','#undo','#undo'].entries()) {
    await undoOne(page,trial,action);
    assert.equal(trial.state.steps,12-i);
    const cells = trial.state.cols.map(col=>col.padStart(12,'-')).join('');
    const known = [...cells].flatMap((card,j)=>
      /[a-j]/.test(card) && !/[a-j]/.test(at13[j]) ? [[j,card.toUpperCase()]] : []);
    assert.equal(known.length,i+1);
    await checkKnown(page,known);
  }
  await checkSpent(page);
  for (const token of route.slice(8,13)) await play(page, trial, token);
  await checkKnown(page,[]);
  await checkSpent(page);

  // # 退三步后仅换选不结束本轮，继续搬牌则不能再使用剩下的两步。
  await restart(page);
  const shorter = newReference();
  for (const token of route.slice(0,5)) await play(page, shorter, token);
  for (let i=0;i<3;i++) await undoOne(page,shorter);
  assert.equal(shorter.state.steps, 2);
  await click(page,0);
  await click(page,2);
  await escape(page);
  await inspectBoard(page, shorter, '换选不结束本轮撤回');
  assert.equal(shorter.history.length,2);
  await play(page,shorter,route[2]);
  await checkSpent(page);

  await reference(page, true);
  const stuck = newReference();
  const sequence = '12>6 2>12 2>12 2>4 2>7 2>5 11>2 11>S 11>S 11>2 11>S 10>11 10>S 10>S 10>S 2>10 2>11 2>3 2>11';
  for (const token of sequence.split(' ')) {
    await play(page, stuck, token);
    assert.equal(await page.locator('dialog[open]').count(), Engine.hasMove(stuck.state) ? 0 : 1);
  }
  const modal = page.locator('dialog[open]').filter({hasText:'暂时无路可走'});
  await undoOne(page,stuck,'#backStep');
  for (const token of sequence.split(' ').slice(-2)) await play(page, stuck, token);
  await modal.waitFor({state:'visible'});
  assert.equal(await modal.locator('#backStep:enabled').count(), 0, '再次无路时不可重复撤回');
  await modal.locator('#showAll').click();
  await allVisible(page,stuck);
  await page.click('#reveal');
  await checkKnown(page,[]);
  await checkSpent(page);
}

async function completeRoute(page) {
  await reference(page, true);
  const trial = newReference();
  let flips = 0;
  for (const [i, token] of route.entries()) {
    const result = await play(page, trial, token);
    flips += Number(result.flipped);
    assert.equal(await page.locator('dialog[open]').count(), i === 144 ? 1 : 0);
    if (i === 103) assert(trial.state.slots.every(Boolean), '第 104 次操作满槽但未失败');
    if (i >= 103 && i <= 107) assert.equal(trial.state.steps, 90);
    if (i === 107) assert.equal(result.count, 2, '第 108 次操作受目标容量限制');
  }
  assert(await page.evaluate(()=>window.playedEffects.some(s=>s.duration>.8 && s.nonzero)), '整列完成音效');
  assert.equal(route.length, 145);
  assert.equal(flips, 108);
  assert.equal(trial.state.steps, 108);
  assert(Engine.won(trial.state));
  await page.click('#view');
  assert.equal(await page.locator('.number .icon').count(), 11);
  if (process.env.WIN_SCREENSHOT) await page.screenshot({path:process.env.WIN_SCREENSHOT});
  await undoOne(page,trial);
  assert.equal(trial.state.steps, 107);
  assert.equal(trial.history.length,4);
  console.log('通过：参考局 145 次操作、108 次翻牌、满槽、限容、胜利及撤回');
}

async function run(browser, url, {live = false, blocked = false} = {}) {
  const context = await browser.newContext({viewport: {width: 1440, height: 900}});
  // # WebKit 的模拟断网也阻断 file:，改为只拦截 HTTP 和 HTTPS。
  if (!live && browser.browserType().name() === 'webkit') {
    await context.route(/^https?:/i, route => route.abort('internetdisconnected'));
  } else if (!live) await context.setOffline(true);
  if (blocked) await context.addInitScript(() => {
    for (const key of ['localStorage','sessionStorage']) {
      Object.defineProperty(window, key, {get() {throw new DOMException('已禁用', 'SecurityError');}});
    }
  });
  await context.addInitScript(observeAudio);
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {if (msg.type() === 'error') errors.push(msg.text());});
  page.on('requestfailed', req => errors.push(req.url()));
  page.on('request', req => {if (!live && /^https?:/.test(req.url())) errors.push(req.url());});
  try {
    const response = await page.goto(url, {timeout:30000});
    if (live) assert(response?.ok(), '线上状态码 ' + response?.status());
    await page.waitForSelector(place(0));
    if (blocked) {
      const initial = await opening(page);
      await move(page, 4, 14);
      await page.click('#undo');
      assert.equal(await page.locator('dialog[open]').count(),0);
      assert.deepEqual(await board(page), initial);
      console.log('通过：禁用所有网页存储时开局、翻牌和撤回');
    } else {
      await layout(page);
      await randomPlay(page);
      await controls(page);
      console.log('通过：三档窗口、图标、随机开局、鼠标和键盘换选、自动取牌、音效开关、刷新、重玩和逐步撤回', live ? page.url() : '离线单文件');
      if (!live) {
        await undoAndStuck(page);
        if (process.env.FULL_ROUTE) await completeRoute(page);
        console.log('通过：连续逐步回退五次、续走结束撤回、已见图案保留、无路提示、明牌开关');
      }
      // # 在全新上下文中验证本局不写入永久存档。
      const written = await page.evaluate(() => {
        try { return [...Object.keys(localStorage), ...Object.keys(sessionStorage)]; }
        catch { return []; }
      });
      assert.deepEqual(written, [], '不应写入浏览器存储');
    }
    assert.deepEqual(errors, [], '不得出现控制台错误、页面异常或资源请求失败');
  } finally {
    if (errors.length) console.error(errors);
    await context.close();
  }
}

async function main() {
  const channel = process.env.CHANNEL || 'chrome';
  const bundled = ['chromium','webkit','firefox'].includes(channel);
  const browser = await (bundled ? playwright[channel] : playwright.chromium).launch({
    headless:true, ...(bundled ? {} : {channel})
  });
  console.log(process.platform, process.arch, channel, browser.version());
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'twelve-trays-'));
  try {
    const copy = path.join(dir, 'index.html');
    await fs.copyFile(path.resolve(__dirname, '../docs/index.html'), copy);
    const url = pathToFileURL(copy).href;
    await run(browser, url);
    await run(browser, url, {blocked:true});
    if (process.env.LIVE_URL) await run(browser, process.env.LIVE_URL, {live:true});
  } finally {
    await browser.close();
    await fs.rm(dir, {recursive:true, force:true});
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
