// # 触控验收使用真实浏览器的触摸输入，保留默认动画，两次触摸之间不人为等待。
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const playwright = require('playwright');
const Engine = require('../src/engine.js');
const Deals = require('../src/deals.js');
const {route, resolve} = require('./reference.js');

const live = process.env.LIVE_URL;
const url = live || pathToFileURL(path.resolve(__dirname, '../docs/index.html')).href;
const count = process.env.FULL_ROUTE === '1' ? route.length : 13;

// # 先读几何位置，连续搬运时直接点坐标，避免元素定位器自动等到动画稳定。
async function targets(page) {
  const result = await page.evaluate(() => {
    const points = [];
    const issues = [];
    function center(el) {
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 ||
          r.width <= 0 || r.height <= 0) issues.push(el.id || el.className);
      return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)];
    }
    for (const el of document.querySelectorAll('header button, .stats')) center(el);
    for (let pos = 0; pos < 18; pos++) {
      const button = document.querySelector('.place[data-pos="' + pos + '"]');
      const point = center(button);
      if (!button.contains(document.elementFromPoint(...point))) issues.push('触摸位置被遮挡 ' + pos);
      points.push(point);
      if (pos >= 12) continue;
      const cells = button.querySelectorAll('.cell');
      if (cells.length !== 12) issues.push('牌格数错误 ' + pos);
      for (const cell of cells) center(cell);
    }
    return {points, issues, touch: window.receivedTouch};
  });
  assert(result.touch > 0, '必须实际收到来自触屏的 pointerdown');
  assert.deepEqual(result.issues, [], '操作栏、整盘与六槽应全部可见');
  return result.points;
}

async function tapControl(page, selector) {
  const el = page.locator(selector);
  await el.waitFor({state:'visible'});
  const box = await el.boundingBox();
  assert(box, selector);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

// # 仅对照可见牌。临时的翻面盖片不属于 12 个固定棋盘格。
async function check(page, game, label, selected = null) {
  const actual = await page.evaluate(() => {
    const at = pos => document.querySelector('.place[data-pos="' + pos + '"]');
    const read = id => Number(document.getElementById(id).textContent);
    return {
      cols: Array.from({length:12}, (_, i) => [...at(i).querySelectorAll('.cell')].slice(0,12)
        .map(c => c.classList.contains('empty') ? '-' :
          c.classList.contains('back') ? '?' : c.dataset.card || '!').join('')),
      slots: Array.from({length:6}, (_, i) => at(i+12).querySelector('[data-card]')?.dataset.card || null),
      selected: [...document.querySelectorAll('.place.selected')].map(el => Number(el.dataset.pos)),
      steps: read('steps'), left: read('left'), completed: read('completed'),
      disabled: document.getElementById('undo').disabled
    };
  });
  const {state, history} = game;
  assert.deepEqual(actual, {
    cols: state.cols.map(col => col.replace(/[a-z]/g, '?').padStart(12,'-')),
    slots: state.slots, selected: selected === null ? [] : [selected],
    steps: state.steps, left: game.undoUsed ? 0 : 1, completed: state.cols.filter(Engine.complete).length,
    disabled: game.undoUsed || !history.length
  }, label);
}

// # 补测按住、滑出和取消等分阶段手势。合成指针事件仅用于这组检查。
async function gestures(page, game) {
  const point = async (pos,type,extra={}) => {
    await page.locator('.place[data-pos="' + pos + '"]').dispatchEvent(type,{
      pointerType:'touch', pointerId:31, isPrimary:true, button:0, bubbles:true,
      clientX:120, clientY:128, ...extra
    });
  };
  await point(5,'pointerdown');
  await check(page, game, '触屏按下已高亮源列，尚未计步',5);
  assert.equal(await page.locator('.place.target').count(),7,'按下即可看到合法落点');
  await point(5,'pointercancel');
  await check(page, game, '触摸取消恢复棋盘');
  await point(5,'pointerdown');
  await point(11,'pointerdown',{isPrimary:false,pointerId:32});
  await point(11,'pointerup',{isPrimary:false,pointerId:32});
  await point(5,'pointerup');
  await check(page, game, '多指缩放不搬牌');
  await point(5,'pointerdown');
  await point(5,'pointerup',{clientX:125});
  await check(page, game, '轻微抖动仍能选中',5);
  await point(11,'pointerdown');
  await check(page, game, '按住目标未释放时不执行搬运',5);
  await point(11,'pointermove',{clientX:170});
  await point(11,'pointerup',{clientX:170});
  await check(page, game, '手势滑出后保留原先选择',5);
  await point(5,'pointerdown');
  await point(5,'pointerup');
  await check(page, game, '再次点选后还原');
}

async function exercise(page) {
  await page.waitForSelector('.place[data-pos="17"]');
  await tapControl(page,'#settings');
  await tapControl(page,'#reference');
  await page.locator('dialog[open]').waitFor({state:'hidden'});
  let game = Engine.create(Deals.reference);
  const points = await targets(page);
  const before = await page.locator('.col .cell').elementHandles();
  const tap = pos => page.touchscreen.tap(...points[pos]);
  await check(page, game, '切换到参考局');
  await gestures(page, game);

  // # 首次触摸只选一次，同一列再次触摸能取消。无效目标不计步，也不重复触发。
  await tapControl(page, '.place[data-pos="0"] .front');
  await check(page, game, '第 1 列顶部轻触一次', 0);
  await tap(0);
  await check(page, game, '同列取消');
  await tap(17);
  await check(page, game, '空槽不能取牌');
  await tap(0);
  await tap(1);
  await check(page, game, '异类不能叠放', 0);
  await tap(17);
  assert(Engine.move(game, 0, 17).ok);
  await check(page, game, '点空槽只存入一张并清除选中');
  await tapControl(page, '#undo');
  assert.equal(await page.locator('[data-depth]').count(),1);
  await tapControl(page, '#cancelUndo');
  await check(page, game, '取消不消耗机会');
  await tapControl(page, '#undo');
  await tapControl(page, '#confirmUndo');
  assert(Engine.undo(game));
  await check(page, game, '退回开局后机会已用完');
  await tap(0);
  await tap(17);
  assert(Engine.move(game,0,17).flipped);
  await tapControl(page, '#undo');
  assert.equal(await page.locator('dialog[open]').count(),0);
  await check(page, game, '再次翻牌不补发机会');
  await tapControl(page, '#restart');
  await tapControl(page, '#confirm');
  game = Engine.create(Deals.reference);
  await check(page, game, '重新开始后有一次机会');

  for (const [index, token] of route.slice(0,count).entries()) {
    const [from, to] = resolve(game.state, token);
    assert(Engine.move(game,from,to).ok, token);
    await tap(from);
    await tap(to);
    await check(page, game, '第 ' + (index + 1) + ' 次触摸搬运 ' + token);
    if (index === 12 && process.env.TOUCH_SHOT) {
      await page.waitForFunction(()=>!document.querySelector('.flying,.flipBack'));
      await page.screenshot({path:process.env.TOUCH_SHOT+'-'+page.viewportSize().width+'.png'});
    }
  }
  if (count === route.length) {
    assert(Engine.won(game.state));
    assert.equal(game.state.steps,108);
    await tapControl(page,'dialog[open] #view');
    await check(page, game, '查看完成棋盘');
  }
  // # 同一面板内调整步数只改变预览，确认后一次回退五次翻牌。
  await tapControl(page, '#undo');
  assert.equal(await page.locator('[data-depth]').count(),5);
  for (const n of [5,2,5]) {
    await tapControl(page, '[data-depth="'+n+'"]');
    assert.equal(await page.locator('[aria-pressed="true"][data-depth]').getAttribute('data-depth'),String(n));
    assert.equal(Number(await page.locator('#targetSteps').textContent()),game.state.steps-n);
    await check(page,game,'预览不改变棋局');
  }
  if (process.env.TOUCH_SHOT) {
    await page.screenshot({path:process.env.TOUCH_SHOT+'-undo-'+page.viewportSize().width+'.png'});
  }
  await tapControl(page, '#confirmUndo');
  assert(Engine.undo(game,5));
  await check(page, game, '一次撤回 5 步，用完机会');
  assert.equal(game.history.length,0);
  assert.equal(await page.evaluate(els=>els.filter(el=>el.isConnected).length,before),144,'连续操作后原有牌格依旧复用');
  assert.equal(await page.locator('.flying,.flipBack,.pressing').count(),0,'撤回后清除剩余动画');
  await Promise.all(before.map(el=>el.dispose()));
}

async function run(browser, width, height) {
  const context = await browser.newContext({
    viewport:{width,height}, screen:{width,height}, isMobile:true, hasTouch:true,
    deviceScaleFactor:2, reducedMotion:'no-preference'
  });
  try {
    if (!live) await context.route(/^https?:/i, route => route.abort('internetdisconnected'));
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    // # 实际事件能辨认触摸输入，部分仿真环境的 maxTouchPoints 仍为零。
    await page.addInitScript(()=>{
      window.addEventListener('pointerdown',e=>{
        if (e.pointerType==='touch') window.receivedTouch = true;
      },true);
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type()==='error') errors.push(msg.text()); });
    page.on('requestfailed', request => errors.push(request.url()));
    const response = await page.goto(url,{timeout:30000});
    if (live) assert(response?.ok(),'线上状态码 ' + response?.status());
    await exercise(page);
    assert.deepEqual(errors, [], '不得出现脚本异常、控制台错误或请求失败');
    console.log('通过', width+'×'+height, '触摸选中、取消、暂存、用后锁定、重玩、连续搬运 '+count+' 次、一次撤回 5 步');
  } finally {
    await context.close();
  }
}

async function main() {
  const channel = process.env.CHANNEL || 'chrome';
  const browser = channel === 'webkit' ? await playwright.webkit.launch() :
    await playwright.chromium.launch(channel === 'chromium' ? {} : {channel});
  try {
    console.log(channel, browser.version(), live || '离线 HTML', '模拟平板触控');
    await run(browser,1024,768);
    await run(browser,820,1180);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
