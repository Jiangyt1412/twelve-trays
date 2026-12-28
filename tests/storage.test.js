const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../src/engine.js');
const Deals = require('../src/deals.js');
const Saves = require('../src/storage.js');

function play(game, token) {
  assert.equal(Engine.move(game, ...Deals.resolve(game.state, token)).ok, true, token);
}

function referenceAt(steps) {
  const game = Engine.create(Deals.reference);
  for (const token of Deals.route.slice(0, steps)) play(game, token);
  return game;
}

test('参考局和新局每一步都可以导出、导入并继续直至通关', () => {
  const random = Deals.generate(Deals.reference, 108);
  for (const [kind, initial, route] of [
    ['reference', Deals.reference, Deals.route],
    ['random', random.initial, random.route]
  ]) {
    let game = Engine.create(initial, kind);
    for (const token of route) {
      const loaded = Saves.decode(Saves.encode(game));
      assert.deepEqual(loaded, game);
      game = loaded;
      play(game, token);
    }
    assert.equal(Engine.won(Saves.decode(Saves.encode(game)).state), true);
  }
});

test('读档后能撤回完整的五步，撤回耗尽后的非零步数也能保存', () => {
  const game = Saves.decode(Saves.encode(referenceAt(13)));
  for (let i = 0; i < 5; i++) assert.equal(Engine.undo(game), true);
  const restored = Saves.decode(Saves.encode(game));
  assert.equal(Engine.undo(restored), false);
  assert.deepEqual(restored.state, referenceAt(8).state);
  for (const token of Deals.route.slice(8, 13)) play(restored, token);
  assert.deepEqual(restored, referenceAt(13));
});

test('拒绝错误版本、初始牌序、总牌数、类别数、容量、暗牌、步数或撤回记录', () => {
  for (const text of [null, 'null', '{', ' '.repeat(65537), '{}']) {
    assert.throws(() => Saves.decode(text));
  }
  const game = referenceAt(13);
  for (const change of [
    g => g.version++,
    g => { g.kind = 'other'; },
    g => g.initial.reverse(),
    g => { g.initial[0] = g.initial[0].toUpperCase(); },
    g => g.state.cols.pop(),
    g => { g.state.cols[5] = g.state.cols[5].slice(1); },
    g => { g.state.cols[5] = 'G'.repeat(13); },
    g => { g.state.slots[0] = 'A'; },
    g => { g.state.slots[0] = 'g'; },
    g => { g.state.slots[0] = 'GG'; },
    g => g.state.slots.push(null),
    g => { g.state.cols[5] = g.state.cols[5].toLowerCase(); },
    g => { g.state.cols[5] = g.state.cols[5].toUpperCase(); },
    g => { g.state.steps = -1; },
    g => { g.state.steps = 0.5; },
    g => { g.state.steps = 1; },
    g => { g.history[0].steps = 100; },
    g => { g.history[3].cols[0] = ''; },
    g => g.history.push(g.state),
    g => { g.state.slots.reverse(); }
  ]) {
    const data = JSON.parse(Saves.encode(game));
    change(data);
    assert.throws(() => Saves.decode(JSON.stringify(data)), String(change));
  }
  // 即使没有可撤回步骤，也不能把两张暗牌调换后导入。
  const fresh = referenceAt(0);
  fresh.state.cols[0] = fresh.state.cols[0].replace('gi', 'ig');
  fresh.state.steps = 10;
  assert.throws(() => Saves.decode(Saves.encode(fresh)), /暗牌/);
});

test('本地存储正常、损坏、不可访问或写入失败时的行为', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  const game = referenceAt(104);
  let value = null;
  const storage = {
    getItem: () => value,
    setItem: (key, text) => { value = text; }
  };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  assert.equal(Saves.load(), null);
  assert.equal(Saves.save(game), true);
  assert.deepEqual(Saves.load(), game);
  value = 'bad-json';
  assert.throws(() => Saves.load(), /JSON/);
  storage.setItem = () => { throw new Error('空间不足'); };
  assert.equal(Saves.save(game), false);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('禁止存储'); }
  });
  assert.equal(Saves.load(), null);
  assert.equal(Saves.save(game), false);
  assert.deepEqual(Saves.decode(Saves.encode(game)), game);
});
