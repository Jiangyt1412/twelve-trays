// # 列字符串由顶到底，大写为明牌，小写为暗牌。空位省略，渲染时统一在上方补齐。
const Engine = (() => {
  const COLUMNS = 12, SLOTS = 6, HEIGHT = 12, HISTORY = 5;
  const faceUp = card => typeof card === 'string' && /^[A-JX]$/.test(card);
  const isPosition = pos => Number.isInteger(pos) && pos >= 0 && pos < COLUMNS + SLOTS;
  const top = (state, pos) => pos < COLUMNS ? state.cols[pos][0] : state.slots[pos - COLUMNS];

  function create(initial, kind = 'reference') {
    return {
      initial: initial.slice(), kind,
      state: {cols: initial.slice(), slots: Array(SLOTS).fill(null), steps: 0},
      history: []
    };
  }

  // # 只数已经翻开的同类牌；大小写不同的同类牌也不能一起搬运。
  function run(state, pos) {
    if (!isPosition(pos) || !faceUp(top(state, pos))) return 0;
    if (pos >= COLUMNS) return 1;
    const col = state.cols[pos];
    let n = 1;
    while (n < col.length && col[n] === col[0]) n++;
    return n;
  }

  function complete(col) {
    return col.length === HEIGHT && faceUp(col[0]) && col === col[0].repeat(HEIGHT);
  }

  function won(state) {
    if (state.cols.length !== COLUMNS || !state.cols.includes('') ||
        state.slots.length !== SLOTS || state.slots.some(card => card !== null)) return false;
    const full = state.cols.filter(complete);
    return full.length === COLUMNS - 1 && new Set(full).size === COLUMNS - 1;
  }

  const reject = reason => ({ok: false, reason, count: 0, card: null});

  // # 选中预览、玩家操作、无路检测和回放都使用同一个合法性判定。
  function plan(state, from, to) {
    if (!isPosition(from) || !isPosition(to)) return reject('位置无效');
    if (from === to) return reject('请选择其他位置');
    if (won(state)) return reject('本局已完成');
    const card = top(state, from);
    if (!card) return reject(from < COLUMNS ? '本列为空' : '这个槽位是空的');
    if (!faceUp(card)) return reject('只能移动顶部明牌');
    let count = 1;
    if (to >= COLUMNS) {
      if (from >= COLUMNS) return reject('请将暂存牌放回棋盘');
      if (state.slots[to - COLUMNS] !== null) {
        return reject(state.slots.includes(null) ? '这个槽位已有牌' : '道具区已满');
      }
    } else {
      const target = state.cols[to];
      if (target.length >= HEIGHT) return reject('本列已满');
      if (target.length && target[0] !== card) return reject('只能叠在相同图案上');
      count = Math.min(run(state, from), HEIGHT - target.length);
    }
    return {ok: true, reason: '', count, card};
  }

  function move(game, from, to) {
    const before = game.state;
    const action = plan(before, from, to);
    if (!action.ok) return {...action, flipped: false};
    const {count, card} = action;
    const cols = before.cols.slice(), slots = before.slots.slice();
    let flipped = false;
    if (from < COLUMNS) {
      const left = cols[from].slice(count);
      // # 先搬完本次选定的牌，再仅翻开新的顶牌。已露出的炸弹也按普通明牌处理。
      flipped = left.length > 0 && !faceUp(left[0]);
      cols[from] = flipped ? left[0].toUpperCase() + left.slice(1) : left;
    } else {
      slots[from - COLUMNS] = null;
    }
    if (to < COLUMNS) cols[to] = card.repeat(count) + cols[to];
    else slots[to - COLUMNS] = card;

    // # 只在翻开问号时记录操作前的完整局面。其余搬运既不计步，也不挤占撤回历史。
    if (flipped) {
      game.history.push(before);
      if (game.history.length > HISTORY) game.history.shift();
    }
    game.state = {cols, slots, steps: before.steps + Number(flipped)};
    return {...action, flipped};
  }

  function undo(game) {
    if (!game.history.length) return false;
    game.state = game.history.pop();
    return true;
  }

  function hasMove(state) {
    if (won(state)) return false;
    for (let from = 0; from < COLUMNS + SLOTS; from++) {
      for (let to = 0; to < COLUMNS + SLOTS; to++) {
        if (plan(state, from, to).ok) return true;
      }
    }
    return false;
  }

  return {create, run, complete, won, plan, move, undo, hasMove};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
