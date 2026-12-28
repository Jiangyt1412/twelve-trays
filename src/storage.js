// 存档仅保存牌局数据。浏览器禁止本地存储时，仍可独立导入和导出 JSON。
const Saves = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const rules = node ? require('./engine.js') : Engine;
  const deals = node ? require('./deals.js') : Deals;
  const key = 'twelve-trays.save.v1';
  const version = 1;
  const same = (a, b) => a.every((value, i) => value === b[i]);

  function check(valid, reason) {
    if (!valid) throw new Error(reason);
  }

  function checkCards(cols, slots) {
    const cards = (cols.join('') + slots.join('')).toUpperCase();
    check(cards.length === 132, '存档中的总牌数应为 132 张');
    for (const card of 'ABCDEFGHIJX') {
      check(cards.split(card).length === 13, '存档中每种图案应各有 12 张');
    }
  }

  function checkInitial(kind, initial) {
    check(kind === 'reference' || kind === 'random', '无法识别牌局类型');
    check(Array.isArray(initial) && initial.length === 12 &&
      initial.every(col => typeof col === 'string' && /^[A-J][a-j]{8}X[a-j]$/.test(col)),
    '存档中的初始牌局不符合规则');
    checkCards(initial, []);
    check((kind === 'reference') === same(initial, deals.reference), '牌局类型与初始牌序不符');
  }

  // 顶部只能是同类明牌。未翻开的部分必须仍在原列原位，含预先可见的炸弹。
  function checkColumn(col, original) {
    check(typeof col === 'string' && col.length <= 12 && /^[A-JXa-j]*$/.test(col),
      '存档中的列容量或牌面无效');
    if (!col) return 11;
    check(/^[A-JX]/.test(col), '列顶不能是暗牌');
    let end = 1;
    while (col[end] === col[0]) end++;
    const rest = col.slice(end);
    if (rest) {
      check(original.endsWith(rest) && col[0] === original[10 - rest.length]?.toUpperCase(),
        '暗牌顺序、翻面状态或叠放方式不正确');
      return 10 - rest.length;
    }
    // 底牌翻开至少需移走上面的十张原始牌。若图案已不同，底牌也曾移走。
    return col[0] === original[10].toUpperCase() ? 10 : 11;
  }

  function readState(data, initial) {
    check(data && Number.isSafeInteger(data.steps) && data.steps >= 0, '存档步数无效');
    const { cols, slots, steps } = data;
    check(Array.isArray(cols) && cols.length === 12, '棋盘应有 12 列');
    check(Array.isArray(slots) && slots.length === 6 &&
      slots.every(s => s === null || (typeof s === 'string' && /^[A-JX]$/.test(s))),
    '道具区应有 6 个槽，每槽最多一张明牌');
    const minSteps = cols.reduce((sum, col, i) => sum + checkColumn(col, initial[i]), 0);
    checkCards(cols, slots);
    check(steps >= minSteps && (steps > 0 || same(cols, initial)), '存档步数与棋盘进度不符');
    return { cols, slots, steps };
  }

  // 从占用格数的增减确定起点、终点，再用正式规则重走，逐格比较结果。
  function checkTransition(before, after) {
    const sizes = s => s.cols.map(c => c.length).concat(s.slots.map(s => s ? 1 : 0));
    const a = sizes(before);
    const b = sizes(after);
    const from = a.findIndex((n, i) => n > b[i]);
    const to = a.findIndex((n, i) => n < b[i]);
    const probe = { state: before, history: [] };
    check(!rules.won(before) && from >= 0 && to >= 0 &&
      rules.move(probe, from, to).ok && probe.state.steps === after.steps &&
      same(probe.state.cols, after.cols) && same(probe.state.slots, after.slots),
    '存档中的撤回记录不连贯');
  }

  function decode(text) {
    check(typeof text === 'string' && text.length <= 65536, '存档文件无效或过大');
    let data;
    try {
      data = JSON.parse(text.trim());
    } catch {
      throw new Error('请选择有效的 JSON 存档');
    }
    check(data && data.version === version, '不支持此存档版本');
    const { kind, initial } = data;
    checkInitial(kind, initial);
    check(Array.isArray(data.history) && data.history.length <= 5, '撤回记录不能超过 5 步');
    const history = data.history.map(snapshot => readState(snapshot, initial));
    const state = readState(data.state, initial);
    for (let i = 0; i < history.length; i++) {
      checkTransition(history[i], history[i + 1] || state);
    }
    return { kind, initial, state, history };
  }

  function encode({ kind, initial, state, history }) {
    return JSON.stringify({ version, kind, initial, state, history });
  }

  function load() {
    let text;
    try {
      text = globalThis.localStorage.getItem(key);
    } catch {
      return null;
    }
    // 解析错误由界面提示，与浏览器禁用存储区分开。
    return text === null ? null : decode(text);
  }

  function save(game) {
    try {
      globalThis.localStorage.setItem(key, encode(game));
      return true;
    } catch {
      return false;
    }
  }

  return { load, save, encode, decode };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Saves;
