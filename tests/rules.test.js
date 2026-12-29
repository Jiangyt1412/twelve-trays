const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../src/engine.js');
const Deals = require('../src/deals.js');
const {route, resolve} = require('./reference.js');

const types = 'ABCDEFGHIJX';
const emptySlots = Array(6).fill(null);

// # 逐步核对牌的实际分布。牌列只存牌、不存占位符，渲染前在上方补空。
function invariant(state) {
  const {cols, slots, steps} = state;
  assert.equal(cols.length, 12);
  assert.equal(slots.length, 6);
  assert.ok(Number.isSafeInteger(steps) && steps >= 0);
  // # 步数随撤回而减少，始终等于开局暗牌数减去当前暗牌数。
  assert.equal(steps, 108 - cols.join('').replace(/[^a-j]/g, '').length);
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
  assert.equal(game.undoUsed, false);
  assert.deepEqual(game.seen, Array(12).fill(12));
  assert.equal(game.revealAll, false);
  for (const col of cols) assert.match(col, /^[A-J][a-j]{8}X[a-j]$/);
  invariant(game.state);
}

// # 确保预览、实际移动、随后的单张翻牌与历史一致。对完整路线每一步均检测胜利。
function play(game, token) {
  const before = game.state;
  const used = game.undoUsed;
  const previousHistory = used ? [] : game.history.slice();
  const seen = game.seen.slice();
  const [from, to] = resolve(before, token);
  const action = Engine.plan(before, from, to);
  const result = Engine.move(game, from, to);
  const {state, history} = game;
  assert.ok(result.ok, [before.steps + 1, token, result.reason].join(' '));
  assert.deepEqual(result, {...action, flipped: result.flipped});
  assert.equal(state.steps, before.steps + Number(result.flipped));
  assert.equal(game.undoUsed, used);
  if (result.flipped && !used) previousHistory.push(before);
  assert.deepEqual(history, previousHistory.slice(-5));
  assert.ok(history.length <= 5);
  if (from < 12) {
    const rest = before.cols[from].slice(action.count);
    assert.equal(result.flipped, /^[a-j]/.test(rest));
    assert.equal(state.cols[from], rest.replace(/^[a-j]/, ch => ch.toUpperCase()));
    if (result.flipped) seen[from] = Math.min(seen[from], rest.length);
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
  assert.deepEqual(game.seen, seen);
  invariant(state);
  return result;
}

function referenceAt(actions) {
  const game = Engine.create(Deals.reference);
  for (const token of route.slice(0, actions)) play(game, token);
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
  // # 引擎不接受行号、暗牌索引或任意牌对象作为来源。
  rejectMove(game, {col: 1, row: 2}, 12, /位置/);
  rejectMove(game, {col: 1, row: 10}, 12, /位置/);
  rejectMove(game, -1, 12, /位置/);
  rejectMove(game, 1.5, 12, /位置/);
  game.state.cols[0] = game.state.cols[0].slice(1);
  assert.equal(Engine.run(game.state, 0), 0);
  rejectMove(game, 0, 12, /明牌/);
});

test('参考局 145 次操作与指定节点，翻牌共 108 步，最后一次操作才通关', () => {
  const game = referenceAt(0);
  const stack = (col, face, count) => {
    assert.equal(game.state.cols[col - 1][0], face);
    assert.equal(Engine.run(game.state, col - 1), count);
  };
  assert.equal(route.length, 145);
  for (const [index, token] of route.entries()) {
    const before = game.state;
    assert.equal(Engine.won(before), false);
    assert.ok(Engine.hasMove(before));
    const result = play(game, token);
    const {cols, slots, steps} = game.state;
    assert.equal(game.history.length, Math.min(steps, 5));
    const operation = index + 1;
    switch (operation) {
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
      case 38:
        assert.equal(steps, 37);
        assert.equal(result.flipped, false);
        break;
      case 58:
        assert.equal(steps, 55);
        assert.equal(token, '3>8');
        assert.equal(result.card, 'J');
        assert.equal(result.count, 6);
        stack(8, 'J', 7);
        stack(3, 'A', 1);
        break;
      case 104:
        assert.equal(steps, 90);
        assert.deepEqual(slots, ['X', 'D', 'X', 'X', 'H', 'F']);
        assert.equal(cols[2], 'Xg');
        assert.ok(Engine.hasMove(game.state));
        break;
      case 105:
      case 106:
      case 107:
        assert.equal(steps, 90);
        assert.equal(token, 'SX>3');
        assert.equal(result.count, 1);
        stack(3, 'X', operation - 103);
        assert.equal(slots[before.slots.indexOf('X')], null);
        assert.equal(slots.filter(Boolean).sort().join(''), 'DFH' + 'X'.repeat(107 - operation));
        break;
      case 108:
        assert.equal(steps, 90);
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
      case 143:
        assert.equal(steps, 108);
        assert.equal(result.flipped, true);
        assert.equal(Engine.won(game.state), false);
        break;
      case 145:
        assert.equal(steps, 108);
        assert.equal(result.flipped, false);
        assert.ok(Engine.won(game.state));
        assert.deepEqual(cols, [...'FBGDXICAEH-J'].map(ch => ch === '-' ? '' : ch.repeat(12)));
        assert.deepEqual(slots, emptySlots);
        break;
    }
  }
});

test('整局各位置换选只看明牌种类，不影响合法搬运、翻牌或撤回', () => {
  const game = referenceAt(0);
  // # 逐局面比对所有列与暂存槽。覆盖空列、满列、相同图案、炸弹和多个有牌槽。
  for (let step = 0; step <= route.length; step++) {
    const before = structuredClone(game);
    const {state} = game;
    const faces = [...state.cols.map(col=>col[0]), ...state.slots];
    for (const [from, card] of faces.entries()) {
      const available = Boolean(card) && step < route.length;
      assert.equal(Engine.canSelect(state,from),available);
      if (!available) continue;
      for (const [to, other] of faces.entries()) {
        const source = Engine.sourceFor(state, from, to);
        const switches = Engine.canSelect(state,to,source);
        assert.equal(switches,Boolean(other) && other !== faces[source]);
        if (switches) assert.equal(Engine.plan(state,source,to).ok,false);
      }
    }
    assert.deepEqual(game,before);
    if (step < route.length) play(game,route[step]);
  }
});

test('道具区根据目标列取牌，重复时先用点中的槽，否则按槽号顺序匹配', () => {
  const game = referenceAt(104);
  const before = structuredClone(game);
  const {state} = game;
  assert.deepEqual(state.slots, ['X', 'D', 'X', 'X', 'H', 'F']);
  // # 点中第三枚炸弹则按选择取回。点到草莓也可以将炸弹放到第三列。
  assert.equal(Engine.sourceFor(state, 15, 2), 15);
  assert.equal(Engine.sourceFor(state, 13, 2), 12);
  assert.equal(Engine.sourceFor(state, 13, 0), 13, '没有薯条时保留原选择');
  assert.equal(Engine.sourceFor(state, 13, 14), 13, '不自动进行槽间搬运');
  assert.equal(Engine.sourceFor(state, 0, 2), 0, '棋盘选列不触发自动取牌');
  assert.deepEqual(game, before);
  // # 大葱和牛奶所在的列均已满，不能因匹配而超出列容量。
  assert.equal(Engine.plan(state, Engine.sourceFor(state, 13, 7), 7).ok, false);
  for (const slot of [12, 14, 15]) {
    const source = Engine.sourceFor(game.state, 13, 2);
    assert.equal(source, slot);
    assert.equal(Engine.move(game, source, 2).flipped, false);
    assert.equal(game.state.slots[slot - 12], null);
    assert.equal(game.state.slots[1], 'D');
    assert.equal(game.state.steps, state.steps);
    assert.deepEqual(game.history, before.history);
    invariant(game.state);
  }
  assert.equal(Engine.sourceFor(game.state, 13, 2), 13);
  assert.equal(Engine.plan(game.state, 13, 2).ok, false);
  const empty = referenceAt(144);
  assert.equal(empty.state.cols[10], '');
  assert.equal(Engine.sourceFor(empty.state, 12, 10), 12, '目标为空列时保留指定槽');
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
  assert.deepEqual(resolve(full.state, 'SX>3'), [12, 2]);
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
  assert.equal(Engine.move(game, 2, 12).flipped, false);
  assert.equal(game.state.cols[2], 'Xg');
  assert.equal(game.state.steps, 90);
  assert.ok(Engine.undo(game));
  assert.deepEqual(game.state, referenceAt(102).state);
  const next = referenceAt(118);
  // # 第 115 次和 117 次操作又各叠入一枚炸弹，恰好有六枚待移走。
  assert.equal(next.state.cols[2], 'XXXXXXg');
  const transfer = play(next, '3>5');
  assert.equal(transfer.count, 6);
  assert.ok(transfer.flipped);
  assert.equal(next.state.cols[2], 'G');
  assert.ok(Engine.undo(next));
  assert.equal(next.state.cols[2], 'XXXXXXg');
});

// # 失败的请求必须保留棋盘、历史和本局机会。
function rejectUndo(game, count) {
  const before = structuredClone(game);
  assert.equal(Engine.undo(game, count), false);
  assert.deepEqual(game, before);
}

test('未翻牌、指定多步或参数无效时不消耗机会', () => {
  const game = referenceAt(0);
  rejectUndo(game);
  play(game, route[0]);
  rejectUndo(game, 2);
  for (const token of route.slice(1, 6)) play(game, token);
  assert.equal(game.history.length, 5);
  for (const count of [0, -1, 1.5, 2, 5, 6, NaN, Infinity, '1', true, null]) {
    rejectUndo(game, count);
  }
  for (let i = 0; i < 5; i++) assert.ok(Engine.undo(game));
  assert.deepEqual(game.state, referenceAt(1).state);
  rejectUndo(game);
});

test('每局一轮逐步撤回，最多连续五次，重新搬牌后本轮结束', () => {
  for (let n = 1; n <= 5; n++) {
    const game = referenceAt(13);
    const step13 = structuredClone(game.state);
    const seen = game.seen.slice();
    for (let i = 1; i <= n; i++) {
      assert.equal(Engine.undo(game), true);
      assert.deepEqual(game.state, referenceAt(13 - i).state);
      assert.equal(game.undoUsed, true);
      assert.equal(game.history.length, 5 - i);
      assert.deepEqual(game.seen, seen);
      rejectMove(game, 0, 0, /其他位置/);
      rejectUndo(game, 2);
    }
    if (n === 5) rejectUndo(game);
    // # 重走原路线，每张暗牌必须相同。即使又翻满五步，也不能再次撤回。
    for (const token of route.slice(13 - n, 13)) play(game, token);
    assert.deepEqual(game.state, step13);
    rejectUndo(game);
    for (const token of route.slice(13, 18)) play(game, token);
    assert.deepEqual(game.history, []);
    rejectUndo(game, 1);
    rejectUndo(game, 5);
    const replay = Engine.create(game.initial, game.kind);
    opening(replay);
    play(replay, route[0]);
    assert.ok(Engine.undo(replay));
    rejectUndo(game);
  }
});

test('撤回保留同一列多张已见图案，仍按原先的顺序逐张解锁', () => {
  const game = referenceAt(0);
  // # 小羊顶牌和第一张问号同类。看过后撤回，不得将两只小羊自动视作同一叠。
  play(game, '2>S');
  play(game, '2>S');
  assert.equal(game.seen[1], 9);
  assert.ok(Engine.undo(game));
  assert.ok(Engine.undo(game));
  assert.deepEqual(game.state, referenceAt(0).state);
  assert.equal(game.seen[1], 9);
  assert.equal(Engine.run(game.state, 1), 1);
  assert.equal(play(game, '2>7').count, 1);
  assert.equal(game.state.steps, 1);
  assert.equal(game.state.cols[1][0], 'B');
  assert.equal(game.seen[1], 9);
  opening(Engine.create(game.initial));
});

test('手动明牌仅影响显示，不改变牌序、可动牌组、翻牌计数、已见范围和撤回', () => {
  const normal = referenceAt(0);
  const revealed = referenceAt(0);
  revealed.revealAll = true;
  // # 交替开关明牌，对照完整参考路线，确认未翻开的牌不会被当成已解锁的明牌。
  for (const [index, token] of route.entries()) {
    revealed.revealAll = index % 2 === 0;
    assert.deepEqual(play(revealed, token), play(normal, token));
    assert.deepEqual(revealed, {...normal, revealAll: index % 2 === 0});
  }
  assert.ok(Engine.won(revealed.state));
  assert.ok(Engine.undo(revealed));
  assert.ok(Engine.undo(normal));
  assert.deepEqual(revealed, {...normal, revealAll: true});
  opening(Engine.create(revealed.initial));
});

test('撤回一步跳过普通搬运和取回，恢复到最近一次翻牌操作前', () => {
  // # 每组依次给出当前操作数、撤回一步后应回到的操作节点。
  for (const [actions, restore] of [[1,0], [38,36], [105,102], [108,102], [109,108], [145,142]]) {
    const trial = referenceAt(actions);
    assert.ok(Engine.undo(trial));
    assert.deepEqual(trial.state, referenceAt(restore).state);
    assert.equal(Engine.won(trial.state), false);
    invariant(trial.state);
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

test('纯移动不计步，连续暂存和取回不消耗撤回记录，翻开问号才形成新快照', () => {
  const game = referenceAt(1);
  const first = structuredClone(game);
  for (let i = 0; i < 12; i++) {
    // # 第 12 列有两盒牛奶，拿走一盒不触发翻牌，放回同样不触发。
    assert.equal(play(game, '12>S').flipped, false);
    assert.equal(play(game, 'SF>12').flipped, false);
  }
  assert.deepEqual(game, first);
  play(game, '12>S');
  const beforeFlip = structuredClone(game.state);
  assert.equal(play(game, '12>S').flipped, true);
  assert.equal(game.state.steps, 2);
  assert.equal(game.history.length, 2);
  const two = structuredClone(game);
  assert.ok(Engine.undo(game));
  assert.deepEqual(game.state, beforeFlip);
  assert.equal(game.history.length, 1);
  assert.equal(play(game, 'SF>12').flipped, false);
  assert.equal(game.history.length, 0);
  rejectUndo(game);
  assert.ok(Engine.undo(two));
  assert.ok(Engine.undo(two));
  assert.deepEqual(two.state, referenceAt(0).state);
  rejectUndo(two);
});

test('逐次退回五次翻牌，跨过普通搬运，纯移动不会恢复撤回机会', () => {
  const game = referenceAt(108);
  const seen = game.seen.slice();
  for (const [i, actions] of [102, 101, 99, 98, 94].entries()) {
    assert.ok(Engine.undo(game));
    assert.deepEqual(game.state, referenceAt(actions).state);
    assert.equal(game.state.steps, 89 - i);
    assert.equal(game.history.length, 4 - i);
    assert.deepEqual(game.seen, seen);
  }
  // # 在撤回五步的局面中，执行一次不翻牌的暂存，仍然不能再撤回。
  rejectUndo(game);
  const stacked = game.state.cols.findIndex((_, i) => Engine.run(game.state, i) > 1);
  const slot = game.state.slots.indexOf(null);
  assert.ok(stacked >= 0 && slot >= 0);
  const result = Engine.move(game, stacked, 12 + slot);
  assert.ok(result.ok && !result.flipped);
  assert.equal(game.state.steps, 85);
  rejectUndo(game);
  invariant(game.state);
});

test('1000 个种子的整副洗牌保持牌量、明暗、炸弹位置及重玩一致，所有普通位置都可变化', () => {
  const seen = new Set([Deals.reference.join()]);
  const positions = Array.from({length:120}, () => new Set());
  const player = referenceAt(13);
  const copy = structuredClone(player);
  let previous = player.initial;
  for (let seed = 0; seed < 1000; seed++) {
    const {initial} = Deals.generate(previous, seed);
    assert.equal(seen.has(initial.join()), false);
    seen.add(initial.join());
    const deck = initial.join('').toUpperCase().replaceAll('X', '');
    for (const [i, card] of [...deck].entries()) positions[i].add(card);
    const start = Engine.create(initial, 'random');
    opening(start);
    // # 每列单独重玩一次，验证翻牌固定，撤回后保留已经看到的图案。
    for (let i = 0; i < 12; i++) {
      const game = Engine.create(start.initial, start.kind);
      assert.ok(play(game, (i + 1) + '>S').flipped);
      assert.equal(game.state.cols[i][0], initial[i][1].toUpperCase());
      assert.ok(Engine.undo(game));
      assert.deepEqual(game.state, start.state);
      assert.equal(game.undoUsed, true);
      assert.equal(game.seen[i], 10);
      assert.ok(play(game, (i + 1) + '>S').flipped);
      assert.equal(game.state.cols[i][0], initial[i][1].toUpperCase());
      assert.equal(Engine.undo(game), false);
      assert.deepEqual(Engine.create(game.initial, game.kind), start);
    }
    previous = initial;
  }
  for (const pool of positions) assert.equal(pool.size, 10);
  assert.deepEqual(player, copy);
  const fixed = Deals.generate(Deals.reference, 1);
  assert.deepEqual(fixed, Deals.generate(Deals.reference, 1));
  const repeated = Deals.generate(fixed.initial, 1).initial;
  assert.notDeepEqual(fixed.initial, repeated);
  opening(Engine.create(repeated, 'random'));
});
