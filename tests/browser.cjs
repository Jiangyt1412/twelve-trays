// 使用真实浏览器，单独运行。依赖 Playwright，不会被打包到游戏页面。
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const playwright = require('playwright');
const Engine = require('../src/engine.js');
const Deals = require('../src/deals.js');
const Saves = require('../src/storage.js');

const key = 'twelve-trays.save.v1';
const place = pos => `.place[data-pos="${pos}"]`;
const saved = async page => Saves.decode(await page.evaluate(k => localStorage.getItem(k), key));
const click = (page, pos) => page.locator(place(pos)).click();
const readNumber = async (page, id) => Number((await page.textContent(id)).match(/\d+/)?.[0]);
const escape = page => page.keyboard.press('Escape');

// 在 Node 中用正式规则生成导入文件。浏览器只通过玩家可操作的界面改变局面。
function fixture(n, extra = []) {
  const game = Engine.create(Deals.reference);
  for (const token of [...Deals.route.slice(0, n), ...extra]) {
    assert(Engine.move(game, ...Deals.resolve(game.state, token)).ok, token);
  }
  return game;
}

async function atStep(page, n) {
  await page.waitForFunction(step =>
    Number(document.querySelector('#steps')?.textContent.match(/\d+/)?.[0]) === step, n);
}

async function move(page, from, to, step, count = 1) {
  await click(page, from);
  const preview = page.locator(place(to) + '.target .preview').first();
  assert.equal(Number((await preview.textContent()).match(/\d+/)?.[0]), count, '落点张数');
  await click(page, to);
  await atStep(page, step);
  // 等搬运及翻面动画结束，再操作下一张，避免测试误触连点保护。
  await page.waitForTimeout(550);
}

async function layout(page) {
  for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080]]) {
    await page.setViewportSize({width, height});
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.waitForTimeout(120);
    const issues = await page.evaluate(() => {
      const out = [];
      const root = document.scrollingElement;
      if (root.scrollHeight > innerHeight + 1 || root.scrollWidth > innerWidth + 1) out.push('页面溢出');
      const visible = el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.top >= -1 && r.left >= -1 &&
          r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
      };
      for (let pos = 0; pos < 18; pos++) {
        const node = document.querySelector('.place[data-pos="' + pos + '"]');
        if (!node || !visible(node)) out.push('位置不可见 ' + pos);
        if (pos >= 12 || !node) continue;
        const cells = Array.from(node.querySelectorAll('.cell'));
        if (cells.length !== 12 || !cells.every(visible)) out.push('牌格越界 ' + pos);
      }
      return out;
    });
    assert.deepEqual(issues, [], `${width}×${height} 布局`);
    if (width === 1440 && process.env.SCREENSHOT) await page.screenshot({path: process.env.SCREENSHOT});
  }
  await page.setViewportSize({width: 1440, height: 900});
}

async function inspectBoard(page, game) {
  // 对照的是玩家看到的问号、空格和明牌，不从网页读取暗牌值。
  const actual = await page.evaluate(() => Array.from({length: 12}, (_, i) => {
    const col = document.querySelector('.place[data-pos="' + i + '"]');
    return Array.from(col.querySelectorAll('.cell'), cell =>
      cell.classList.contains('empty') ? '-' : cell.classList.contains('back') ? '?' :
        cell.dataset.card || '!').join('');
  }));
  const expected = game.state.cols.map(c => c.replace(/[a-z]/g, '?').padStart(12, '-'));
  assert.deepEqual(actual, expected);
  assert.equal(await readNumber(page, '#steps'), game.state.steps);
  assert.equal(await readNumber(page, '#completed'), game.state.cols.filter(Engine.complete).length);
}

async function opening(page) {
  await inspectBoard(page, fixture(0));
  const backs = page.locator('.place .cell.back');
  assert.equal(await backs.count(), 108);
  assert(await backs.evaluateAll(nodes => nodes.every(node => !node.hasAttribute('data-card') &&
    !/小草|小羊|奶酪|草莓|南瓜|牛奶|薯条|大葱|葡萄|蓝莓|炸弹/.test(
      [node, ...node.querySelectorAll('[aria-label],[title],title')].map(n =>
        [n.getAttribute('aria-label'), n.getAttribute('title'), n.textContent].join(' ')).join(' ')))));
  // 验证内联图标有实际可见的矢量内容，能在项目子路径或离线时正常引用。
  const icons = await page.locator('.place .cell[data-card]').evaluateAll(nodes =>
    nodes.filter(n => [...n.querySelectorAll('svg')].some(svg => {
      const b = svg.getBBox();
      return b.width > 0 && b.height > 0;
    })).length);
  assert.equal(icons, 24);
  await click(page, 5);
  await page.waitForSelector(place(5) + '.selected');
  const legal = await page.locator('.place.target').evaluateAll(nodes => nodes.map(el => +el.dataset.pos));
  assert.deepEqual(legal.sort((a,b) => a - b), [11,12,13,14,15,16,17]);
  await escape(page);
  assert.equal(await page.locator('.place.selected').count(), 0);
  await move(page, 5, 11, 1);
  await inspectBoard(page, fixture(1));
  await page.reload();
  await atStep(page, 1);
  await inspectBoard(page, fixture(1));
  await page.click('#undo');
  await atStep(page, 0);
  await page.reload();
  await atStep(page, 0);
  await inspectBoard(page, fixture(0));
}

async function exportGame(page) {
  await page.click('#settings');
  const event = page.waitForEvent('download');
  await page.click('#export');
  const download = await event;
  const data = await fs.readFile(await download.path(), 'utf8');
  await escape(page);
  return data;
}

async function importGame(page, text, expected) {
  await page.click('#settings');
  await page.setInputFiles('#importFile', {name: 'game.json', mimeType: 'application/json', buffer: Buffer.from(text)});
  if (!expected) {
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('版本'));
    await page.waitForSelector('#toast', {state: 'visible'});
    assert.equal(await page.locator('dialog[open]').count(), 0);
    return;
  }
  await page.click('#confirm');
  await atStep(page, expected.state.steps);
  await inspectBoard(page, expected);
}

async function controls(page) {
  await page.click('#help');
  await page.waitForSelector('dialog[open]');
  await escape(page);
  await click(page, 0);
  await click(page, 0);
  assert.equal(await page.locator('.place.selected').count(), 0);
  await click(page, 0);
  await click(page, 1);
  await page.waitForSelector('#toast', {state: 'visible'});
  assert.match(await page.textContent('#toast'), /相同/);
  await escape(page);
  await inspectBoard(page, fixture(0));

  // 点在下方的问号或炸弹上，均不能透视或从中间抽牌。
  for (const selector of ['.back', '[data-card="X"]']) {
    const box = await page.locator(place(0) + ' .cell' + selector).first().boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await inspectBoard(page, fixture(0));
    if (await page.locator('.place.selected').count()) {
      await click(page, 17);
      await atStep(page, 1);
      await page.waitForTimeout(550);
      assert.equal((await saved(page)).state.slots[5], 'A');
      await page.click('#undo');
      await atStep(page, 0);
    }
  }
  for (const shortcut of ['Control+z', 'Meta+z']) {
    await move(page, 5, 11, 1);
    await page.keyboard.press(shortcut);
    await atStep(page, 0);
    await inspectBoard(page, fixture(0));
  }
  await click(page, 5);
  await page.locator(place(11)).dblclick({delay: 10});
  await atStep(page, 1);
  await page.waitForTimeout(550);
  assert.deepEqual(await saved(page), fixture(1), '连续点击只能结算一次');
  await page.click('#undo');
  await atStep(page, 0);
  await page.click('#settings');
  const reduce = page.locator('#reduce');
  if (!await reduce.isChecked()) {
    const label = page.locator('label[for="reduce"], label:has(#reduce)').first();
    if (await label.count()) await label.click();
    else await reduce.check();
  }
  assert(await reduce.isChecked());
  await escape(page);

  await move(page, 5, 11, 1);
  const text = await exportGame(page);
  assert.deepEqual(Saves.decode(text), fixture(1));
  await page.click('#new');
  await page.waitForSelector('#confirm');
  await escape(page);
  await inspectBoard(page, fixture(1));
  await page.click('#new');
  await page.click('#confirm');
  await atStep(page, 0);
  const fresh = await saved(page);
  assert.equal(fresh.kind, 'random');
  assert.notDeepEqual(fresh.initial, Deals.reference);
  await move(page, 0, 17, 1);
  await page.click('#restart');
  await page.click('#confirm');
  await atStep(page, 0);
  assert.deepEqual(await saved(page), fresh, '重玩应恢复同一新局暗牌顺序');
  await move(page, 0, 17, 1);
  await page.click('#settings');
  await page.click('#reference');
  await page.click('#confirm');
  await atStep(page, 0);
  await inspectBoard(page, fixture(0));
  await importGame(page, text, fixture(1));
  await importGame(page, '{"version":999}');
  assert.deepEqual(await saved(page), fixture(1), '拒绝坏档时不得覆盖进度');
  return text;
}

async function endgame(page) {
  // 两个真实满槽盘面。第一个还可以取回三枚炸弹，另一个再走一步才无路。
  const full = fixture(104);
  await importGame(page, Saves.encode(full), full);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  for (const slot of [12, 14, 15]) {
    const n = full.state.steps + 1;
    await move(page, slot, 2, n);
    assert(Engine.move(full, slot, 2).ok);
    assert.deepEqual(await saved(page), full);
  }
  await move(page, 11, 10, 108, 2);
  await inspectBoard(page, fixture(108));
  assert.deepEqual(await saved(page), fixture(108));
  const almostStuck = fixture(0, '12>6 2>12 2>12 2>4 2>7 2>5 11>2 11>S 11>S 11>2 11>S 10>11 10>S 10>S 10>S 2>10 2>11 2>3'.split(' '));
  await importGame(page, Saves.encode(almostStuck), almostStuck);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await move(page, 1, 10, 19);
  const stuck = page.locator('dialog[open]').filter({hasText: '暂时无路可走'});
  await stuck.getByRole('button', {name: /撤回/}).click();
  await atStep(page, 18);
  await inspectBoard(page, almostStuck);
  const last = fixture(144);
  await importGame(page, Saves.encode(last), last);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await move(page, 12, 7, 145);
  await page.waitForSelector('dialog[open] #view');
  await page.click('#view');
  await inspectBoard(page, fixture(145));
  await page.click('#settings');
  assert.equal(await readNumber(page, '#record'), 145);
  await escape(page);
  await page.click('#undo');
  await atStep(page, 144);
  await inspectBoard(page, last);
}

// # 可选的整局界面验收，逐次点击真实棋盘，并核对预览、牌面、存档和结局。
async function completeRoute(page) {
  const trial = fixture(0);
  await importGame(page, Saves.encode(trial), trial);
  for (const token of Deals.route) {
    const [from,to] = Deals.resolve(trial.state,token);
    const {count,ok} = Engine.move(trial,from,to);
    assert(ok, token);
    await click(page,from);
    const preview = page.locator(place(to) + '.target .preview');
    assert.equal(Number((await preview.textContent()).match(/\d+/)?.[0]), count, token);
    await click(page,to);
    await inspectBoard(page,trial);
    assert.deepEqual(await saved(page),trial);
    assert.equal(await page.locator('dialog[open]').count(), Engine.won(trial.state) ? 1 : 0);
  }
  await page.click('#view');
  assert.equal(await page.locator('.number .icon').count(), 11);
  if (process.env.WIN_SCREENSHOT) await page.screenshot({path:process.env.WIN_SCREENSHOT});
  console.log('通过：逐次点击完成参考局 145 步、存档比对、11 列对勾和通关弹窗');
}

async function run(browser, url, {live = false, blocked = false, data} = {}) {
  const context = await browser.newContext({viewport: {width: 1440, height: 900}, acceptDownloads: true});
  // # Playwright 的 WebKit 离线模式连 file: 导航也拦截，改为逐一阻断网络请求。
  if (!live && browser.browserType().name() === 'webkit') {
    await context.route(/^https?:/i, route => route.abort('internetdisconnected'));
  } else if (!live) await context.setOffline(true);
  if (blocked) await context.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {get() {throw new DOMException('已禁用', 'SecurityError');}});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {if (msg.type() === 'error') errors.push(msg.text());});
  page.on('requestfailed', req => errors.push(req.url()));
  page.on('request', req => {if (!live && /^https?:/.test(req.url())) errors.push(req.url());});
  try {
    const response = await page.goto(url, {timeout: 30000});
    if (live) assert(response?.ok(), `线上状态码 ${response?.status()}`);
    await page.waitForSelector(place(0));
    if (blocked) {
      await importGame(page, data, fixture(1));
      await move(page, 7, 5, 2);
      assert.deepEqual(Saves.decode(await exportGame(page)), fixture(2));
      console.log('通过：禁用本地存储时导入、移动和导出');
    } else {
      await layout(page);
      await opening(page);
      console.log('通过：三档窗口、图标、首步、刷新、撤回和再次刷新', live ? page.url() : '离线单文件');
      if (!live) {
        data = await controls(page);
        await endgame(page);
        if (process.env.FULL_ROUTE) await completeRoute(page);
        console.log('通过：快捷键、切换、重玩、存档、满槽取回、限容预览、无路提示和胜利');
      }
    }
    assert.deepEqual(errors, [], '不得出现控制台错误、页面异常或资源请求失败');
    return data;
  } finally {
    if (errors.length) console.error(errors);
    await context.close();
  }
}

async function main() {
  const channel = process.env.CHANNEL || 'chrome';
  const bundled = ['chromium', 'webkit', 'firefox'].includes(channel);
  const browser = await (bundled ? playwright[channel] : playwright.chromium).launch({
    headless: true, ...(bundled ? {} : {channel})
  });
  console.log(process.platform, process.arch, channel, browser.version());
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'twelve-trays-'));
  try {
    const copy = path.join(dir, 'index.html');
    await fs.copyFile(path.resolve(__dirname, '../docs/index.html'), copy);
    const url = pathToFileURL(copy).href;
    const data = await run(browser, url);
    await run(browser, url, {blocked: true, data});
    if (process.env.LIVE_URL) await run(browser, process.env.LIVE_URL, {live: true});
  } finally {
    await browser.close();
    await fs.rm(dir, {recursive: true, force: true});
  }
}

main().catch(e => {console.error(e); process.exitCode = 1;});
