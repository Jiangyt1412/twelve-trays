const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../src/engine.js');
const Deals = require('../src/deals.js');

const types = 'ABCDEFGHIJX';
const emptySlots = Array(6).fill(null);

// 逐步核对牌的实际分布。牌列只存牌、不存占位符，渲染前在上方补空。
function invariant(state) {
  const {cols, slots, steps} = state;
  assert.equal(cols.length, 12);
  assert.equal(slots.length, 6);
  assert.ok(Number.isSafeInteger(steps) && steps >= 0);
  for (const col of cols) {
    assert.match(col, /^(?:[A-JX][A-JXa-j]{0,11})?$/);
    assert.match(col.padStart(12, '-'), /^-*[A-JXa-j]*$/);
  }
  for (const slot of slots) {
    if (slot === null) continue;
    assert.equal(typeof slot, 'string');
    assert.match(slot, /^[A-JX]$/);
  }
  const cards = (cols.join('') + slots.join('')).toUpperCase();
  assert.equal(cards.length, 132);
  for (const type of types) assert.equal(cards.split(type).length - 1, 12, type);
}

function opening(game) {
  const {cols, slots, steps} = game.state;
  assert.equal(steps, 0);
  assert.deepEqual(cols, game.initial);
  assert.deepEqual(slots, emptySlots);
  assert.deepEqual(game.history, []);
  for (const col of cols) assert.match(col, /^[A-J][a-j]{8}X[a-j]$/);
  invariant(game.state);
}

// 确保预览、实际移动、随后的单张翻牌与历史一致。对完整路线每一步均检测胜利。
function play(game, token) {
  const before = game.state;
  const [from, to] = Deals.resolve(before, token);
  const action = Engine.plan(before, from, to);
  const result = Engine.move(game, from, to);
  const {state, history} = game;
  assert.ok(result.ok, [before.steps + 1, token, result.reason].join(' '));
  assert.deepEqual(result, {...action, flipped: result.flipped});
  assert.equal(state.steps, before.steps + 1);
  assert.equal(history.at(-1), before);
  assert.ok(history.length <= 5);
  if (from < 12) {
    const rest = before.cols[from].slice(action.count);
    assert.equal(result.flipped, /^[a-j]/.test(rest));
    assert.equal(state.cols[from], rest.replace(/^[a-j]/, ch => ch.toUpperCase()));
  } else {
    assert.equal(action.count, 1);
    assert.equal(state.slots[from - 12], null);
    assert.equal(result.flipped, false);
  }
  if (to < 12) {
    assert.equal(state.cols[to], action.card.repeat(action.count) + before.cols[to]);
  } else {
    assert.equal(action.count, 1);
    assert.equal(state.slots[to - 12], action.card);
  }
  invariant(state);
  return result;
}

function referenceAt(step) {
  const game = Engine.create(Deals.reference);
  for (const token of Deals.route.slice(0, step)) play(game, token);
  return game;
}

function rejectMove(game, from, to, message) {
  const before = structuredClone(game);
  const action = Engine.move(game, from, to);
  assert.equal(action.ok, false);
  assert.match(action.reason, message);
  assert.deepEqual(game, before);
}

test('参考局开局结构、可叠列、暗牌与提前可见的炸弹', () => {
  const game = referenceAt(0);
  opening(game);
  const {cols} = game.state;
  assert.equal(cols.map(col => col[0]).join(''), 'ABCDEFBGHIJF');
  const moves = [];
  for (let from = 0; from < 12; from++) {
    for (let to = 0; to < 12; to++) {
      if (Engine.plan(game.state, from, to).ok) moves.push([from + 1, to + 1]);
    }
    for (let to = 12; to < 18; to++) {
      const action = Engine.plan(game.state, from, to);
      assert.ok(action.ok);
      assert.equal(action.card, cols[from][0]);
      assert.equal(action.count, 1);
      const trial = referenceAt(0);
      Engine.move(trial, from, to);
      assert.equal(trial.state.cols[from].slice(-2), cols[from].slice(-2));
    }
  }
  assert.deepEqual(moves, [[2,7], [6,12], [7,2], [12,6]]);
  // 引擎不接受行号、暗牌索引或任意牌对象作为来源。
  rejectMove(game, {col: 1, row: 2}, 12, /位置/);
  rejectMove(game, {col: 1, row: 10}, 12, /位置/);
  rejectMove(game, -1, 12, /位置/);
  rejectMove(game, 1.5, 12, /位置/);
  game.state.cols[0] = game.state.cols[0].slice(1);
  assert.equal(Engine.run(game.state, 0), 0);
  rejectMove(game, 0, 12, /明牌/);
});

test('固定路线全部 145 步与指定节点，145 步首次通关', () => {
  const game = referenceAt(0);
  const stack = (col, face, count) => {
    assert.equal(game.state.cols[col - 1][0], face);
    assert.equal(Engine.run(game.state, col - 1), count);
  };
  assert.equal(Deals.route.length, 145);
  for (const token of Deals.route) {
    const before = game.state;
    assert.equal(Engine.won(before), false);
    assert.ok(Engine.hasMove(before));
    const result = play(game, token);
    const {cols, slots, steps} = game.state;
    assert.equal(game.history.length, Math.min(steps, 5));
    switch (steps) {
      case 1:
        stack(12, 'F', 2);
        stack(6, 'G', 1);
        break;
      case 2:
        stack(6, 'G', 2);
        stack(8, 'A', 1);
        break;
      case 3:
        assert.equal(result.count, 1);
        assert.equal(result.flipped, true);
        stack(2, 'B', 1);
        stack(7, 'B', 2);
        break;
      case 5:
        stack(6, 'G', 3);
        stack(1, 'I', 1);
        break;
      case 7:
        assert.equal(token, '7>10');
        assert.equal(result.count, 2);
        assert.equal(result.flipped, true);
        stack(10, 'B', 3);
        stack(7, 'B', 1);
        break;
      case 10:
        assert.deepEqual(slots, ['G', null, null, null, null, null]);
        stack(4, 'C', 1);
        break;
      case 13:
        stack(3, 'F', 3);
        stack(12, 'B', 1);
        break;
      case 58:
        assert.equal(token, '3>8');
        assert.equal(result.card, 'J');
        assert.equal(result.count, 6);
        stack(8, 'J', 7);
        stack(3, 'A', 1);
        break;
      case 104:
        assert.deepEqual(slots, ['X', 'D', 'X', 'X', 'H', 'F']);
        assert.equal(cols[2], 'Xg');
        assert.ok(Engine.hasMove(game.state));
        break;
      case 105:
      case 106:
      case 107:
        assert.equal(token, 'SX>3');
        assert.equal(result.count, 1);
        stack(3, 'X', steps - 103);
        assert.equal(slots[before.slots.indexOf('X')], null);
        assert.equal(slots.filter(Boolean).sort().join(''), 'DFH' + 'X'.repeat(107 - steps));
        break;
      case 108:
        assert.equal(token, '12>11');
        assert.equal(Engine.run(before, 11), 3);
        assert.equal(before.cols[10].length, 10);
        assert.equal(result.count, 2);
        assert.equal(result.flipped, false);
        assert.equal(cols[11], before.cols[11].slice(2));
        stack(12, 'A', 1);
        assert.match(cols[11], /^A[a-j]/);
        assert.equal(cols[10].length, 12);
        break;
      case 145:
        assert.ok(Engine.won(game.state));
        assert.deepEqual(cols, [...'FBGDXICAEH-J'].map(ch => ch === '-' ? '' : ch.repeat(12)));
        assert.deepEqual(slots, emptySlots);
        break;
    }
  }
});

test('不匹配、满列、自移、槽满、槽间移动与无效槽位均不改变历史', () => {
  const game = referenceAt(1);
  rejectMove(game, 0, 1, /相同图案/);
  rejectMove(game, 1, 1, /其他位置/);
  rejectMove(game, 0, 11, /本列已满/);
  rejectMove(game, 12, 3, /空/);
  rejectMove(game, 1, 18, /位置/);
  const full = referenceAt(104);
  rejectMove(full, 0, 12, /道具区已满/);
  rejectMove(full, 12, 13, /棋盘/);
  rejectMove(full, 12, 0, /相同图案/);
  rejectMove(full, 12, 1, /已满/);
  assert.ok(Engine.move(full, 11, 10).ok);
  assert.ok(Engine.move(full, 15, 2).ok);
  invariant(full.state);
});

test('一叠每次仅暂存一张，可选择任意槽并自由取回重复牌', () => {
  const game = referenceAt(1);
  const before = structuredClone(game.state);
  const first = Engine.move(game, 11, 17);
  assert.equal(first.count, 1);
  assert.equal(first.flipped, false);
  assert.equal(game.state.cols[11], before.cols[11].slice(1));
  assert.equal(game.state.slots[5], 'F');
  rejectMove(game, 11, 17, /已有牌/);
  assert.ok(Engine.move(game, 11, 14).flipped);
  assert.deepEqual(game.state.slots, [null, null, 'F', null, null, 'F']);
  invariant(game.state);
  const full = referenceAt(104);
  assert.deepEqual(Deals.resolve(full.state, 'SX>3'), [12, 2]);
  assert.ok(Engine.move(full, 15, 2).ok);
  assert.deepEqual(full.state.slots, ['X', 'D', 'X', null, 'H', 'F']);
  assert.ok(Engine.move(full, 12, 2).ok);
  invariant(full.state);
});

test('移除最后一枚露出的炸弹后才翻底牌，可以准确撤回', () => {
  const game = referenceAt(103);
  const move = play(game, '3>S');
  assert.equal(move.flipped, false);
  assert.equal(game.state.cols[2], 'Xg');
  play(game, 'SX>3');
  const before = structuredClone(game.state);
  assert.equal(Engine.move(game, 2, 12).flipped, false);
  assert.equal(game.state.cols[2], 'Xg');
  assert.ok(Engine.undo(game));
  assert.deepEqual(game.state, before);
  const next = referenceAt(118);
  // 第 115 步和 117 步又各叠入一枚炸弹，恰好有六枚待移走。
  assert.equal(next.state.cols[2], 'XXXXXXg');
  const transfer = play(next, '3>5');
  assert.equal(transfer.count, 6);
  assert.ok(transfer.flipped);
  assert.equal(next.state.cols[2], 'G');
  assert.ok(Engine.undo(next));
  assert.equal(next.state.cols[2], 'XXXXXXg');
});

test('最近五步滚动撤回，翻牌、取回、重复操作均恢复原序', () => {
  const game = referenceAt(13);
  const step13 = structuredClone(game.state);
  for (let i = 1; i <= 5; i++) {
    assert.ok(Engine.undo(game));
    assert.equal(game.history.length, 5 - i);
  }
  assert.deepEqual(game.state, referenceAt(8).state);
  assert.equal(Engine.undo(game), false);
  for (const token of Deals.route.slice(8, 13)) play(game, token);
  assert.deepEqual(game.state, step13);
  assert.deepEqual(game, referenceAt(13));
  for (const step of [1, 38, 105, 108, 145]) {
    const trial = referenceAt(step);
    assert.ok(Engine.undo(trial));
    assert.deepEqual(trial.state, referenceAt(step - 1).state);
    assert.equal(Engine.won(trial.state), false);
  }
});

test('换序和换空列仍可胜利，暗牌、槽内余牌或重复成列不能胜利', () => {
  const game = referenceAt(144);
  assert.ok(game.state.cols.every(col => !/[a-j]/.test(col)));
  assert.equal(Engine.won(game.state), false);
  game.state.cols.reverse();
  assert.ok(Engine.move(game, 12 + game.state.slots.indexOf('A'), 4).ok);
  assert.ok(Engine.won(game.state));
  const state = structuredClone(game.state);
  state.slots[0] = 'A';
  assert.equal(Engine.won(state), false);
  state.slots[0] = null;
  state.cols[0] = state.cols[0].toLowerCase();
  assert.equal(Engine.complete(state.cols[0]), false);
  assert.equal(Engine.won(state), false);
  state.cols[0] = state.cols[2];
  assert.equal(Engine.won(state), false);
});

test('实际可达的无路局面，存在合法操作时不提前判定，撤回后恢复', () => {
  const game = referenceAt(0);
  const path = '12>6 2>12 2>12 2>4 2>7 2>5 11>2 11>S 11>S 11>2 11>S 10>11 10>S 10>S 10>S 2>10 2>11 2>3 2>11';
  for (const token of path.split(' ')) {
    assert.ok(Engine.hasMove(game.state));
    play(game, token);
  }
  assert.equal(Engine.won(game.state), false);
  for (let from = 0; from < 18; from++) {
    for (let to = 0; to < 18; to++) assert.equal(Engine.plan(game.state, from, to).ok, false);
  }
  assert.equal(Engine.hasMove(game.state), false);
  assert.ok(Engine.undo(game));
  assert.ok(Engine.hasMove(game.state));
});

test('新局 200 个不同种子、200 种布局，逐步检测守恒、合法性、首次胜利和重玩', () => {
  const seen = new Set([Deals.reference.join()]);
  const player = referenceAt(13);
  const copy = structuredClone(player);
  let previous = player.initial;
  for (let seed = 0; seed < 200; seed++) {
    const {initial, route} = Deals.generate(previous, seed);
    assert.equal(seen.has(initial.join()), false);
    seen.add(initial.join());
    assert.equal(route.length, 145);
    const game = Engine.create(initial, 'random');
    opening(game);
    const start = structuredClone(game);
    for (const token of route) {
      assert.equal(Engine.won(game.state), false);
      play(game, token);
    }
    assert.equal(game.state.steps, 145);
    assert.ok(Engine.won(game.state));
    assert.deepEqual(Engine.create(game.initial, game.kind), start);
    previous = initial;
  }
  assert.deepEqual(player, copy);
  const fixed = Deals.generate(Deals.reference, 1);
  assert.deepEqual(fixed, Deals.generate(Deals.reference, 1));
  assert.notDeepEqual(fixed.initial, Deals.generate(fixed.initial, 1).initial);
});
