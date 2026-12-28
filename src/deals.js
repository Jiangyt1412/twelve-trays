// 参考局为附件提供的可解样例。这里只将路线用于验证和测试，不向玩家推荐步骤。
const Deals = ((rules) => {
  const columns = [
    'AGIAAAHGJXF', 'BBDBEJICIXB', 'CDFEJACDFXG', 'DGCFHEEEEXE', 'EAHHIDCFJXG', 'FGJCCADFJXB',
    'BBBJGHHBIXC', 'GAGBEJEIHXH', 'HHIAGIDFFXE', 'IBEDJICDDXD', 'JFDJFIHHAXA', 'FBCACGIGCXJ'
  ];
  const layout = col => col[0] + col.slice(1, 9).toLowerCase() + col[9] + col[10].toLowerCase();
  const reference = Object.freeze(columns.map(layout));
  const route = Object.freeze(`
    6>12 8>6 2>7 1>8 1>6 10>1 7>10 2>7 4>2 4>S
    3>4 3>2 12>3 7>12 10>7 5>10 5>8 9>5 9>5 9>1
    8>9 6>8 11>6 11>3 11>2 11>6 3>11 3>10 6>3 4>6
    4>11 5>4 5>4 1>5 1>9 9>1 8>9 SG>9 7>8 7>3
    7>S 7>4 4>7 10>4 2>10 2>S 2>4 2>3 2>5 2>6
    2>5 2>S SB>2 8>2 12>2 8>4 12>6 3>8 1>3 1>S
    1>7 SG>1 9>1 SA>12 5>9 10>5 10>S 10>S 6>10 6>10
    6>12 5>6 5>10 11>5 11>S 11>S 7>11 7>2 9>7 SI>7
    SI>7 9>6 9>5 5>9 SJ>5 8>5 8>4 8>S 11>8 3>11
    3>S 6>3 6>9 6>5 6>S 6>2 7>6 SI>6 7>S 10>7
    SC>7 10>S 3>10 3>S SX>3 SX>3 SX>3 12>11 12>S 12>7
    12>1 12>6 12>S 12>7 12>3 5>12 5>3 5>S 3>5 1>3
    1>12 1>5 9>1 SF>1 SG>3 SG>3 9>5 4>9 4>9 4>9
    4>9 4>5 4>9 10>4 10>5 10>4 SD>4 8>10 8>5 8>10
    SH>10 11>8 11>5 11>8 SA>8
  `.trim().split(/\s+/));

  // 每行分别为列号、起牌、末牌、首个对应操作。表内编号从 1 开始。
  const spans = [
    [5,1,2,16], [9,1,3,18], [11,1,4,23], [7,4,6,40], [2,4,9,46],
    [10,5,6,67], [11,6,7,75], [8,7,8,87], [6,8,9,93], [12,5,9,110]
  ];

  // 仅在验证路线时按最小编号选槽。找不到槽时返回非法位置，不能误用第 12 列。
  function resolve(state, token) {
    const [a, b] = token.split('>');
    const slot = card => {
      const index = state.slots.indexOf(card);
      return index < 0 ? -1 : 12 + index;
    };
    return [a[0] === 'S' ? slot(a[1]) : Number(a) - 1, b === 'S' ? slot(null) : Number(b) - 1];
  }

  // 可复现的 32 位伪随机序列，用来测试不同洗牌结果。
  function randomSource(seed) {
    let x = seed >>> 0;
    return () => {
      x = (x + 0x6D2B79F5) >>> 0;
      let n = Math.imul(x ^ (x >>> 15), 1 | x);
      n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
  }

  function permutation(length, random) {
    const p = Array.from({length}, (_, i) => i);
    for (let i = length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    return p;
  }

  // 数字始终表示列号，S 后面的字母表示要取回的牌。两者都必须同步置换。
  function remap(cols, tokens, positions, faces) {
    const initial = Array(12);
    const rename = value => value.replace(/[A-J]/g, ch => faces[ch.charCodeAt(0) - 65]);
    cols.forEach((col, i) => { initial[positions[i]] = layout(rename(col)); });
    const steps = tokens.map(token => rename(token).replace(/\d+/g, n => positions[Number(n) - 1] + 1));
    return {initial, route: steps};
  }

  function shuffle(random) {
    const cols = columns.slice(), tokens = route.slice();
    for (const [column, start, end, step] of spans) {
      const order = permutation(end - start + 1, random);
      const col = cols[column - 1];
      const segment = order.map(offset => col[start - 1 + offset]).join('');
      cols[column - 1] = col.slice(0, start - 1) + segment + col.slice(end);
      const moves = order.map(offset => tokens[step - 1 + offset]);
      tokens.splice(step - 1, order.length, ...moves);
    }
    const positions = permutation(12, random);
    const faces = permutation(10, random).map(index => 'ABCDEFGHIJ'[index]);
    return remap(cols, tokens, positions, faces);
  }

  // 每次验证使用单独的牌局对象。只接收所有移动合法且最终通关的方案。
  function verified(deal, previous) {
    const sameAs = other => other && deal.initial.every((col, i) => col === other[i]);
    if (sameAs(reference) || sameAs(previous)) return false;
    const trial = rules.create(deal.initial, 'random');
    for (const token of deal.route) {
      if (!rules.move(trial, ...resolve(trial.state, token)).ok) return false;
    }
    return rules.won(trial.state);
  }

  function generate(previousInitial, seed = Math.floor(Math.random() * 4294967296)) {
    const random = randomSource(seed);
    for (let attempt = 0; attempt < 32; attempt++) {
      const deal = shuffle(random);
      if (verified(deal, previousInitial)) return deal;
    }
    // 备用局只轮转列号，保留固定局的合法性，并再次完整回放。
    for (const shift of [1, 2]) {
      const positions = columns.map((_, i) => (i + shift) % 12);
      const deal = remap(columns, route, positions, 'ABCDEFGHIJ');
      if (verified(deal, previousInitial)) return deal;
    }
    throw new Error('牌局验证失败，请切换到参考局');
  }

  return {reference, route, resolve, generate};
})(typeof module !== 'undefined' && module.exports ? require('./engine.js') : Engine);

if (typeof module !== 'undefined' && module.exports) module.exports = Deals;
