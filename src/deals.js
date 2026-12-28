// # 参考局仅供手动切换，不参与随机局的生成。
const Deals = (() => {
  const columns = [
    'AGIAAAHGJXF', 'BBDBEJICIXB', 'CDFEJACDFXG', 'DGCFHEEEEXE', 'EAHHIDCFJXG', 'FGJCCADFJXB',
    'BBBJGHHBIXC', 'GAGBEJEIHXH', 'HHIAGIDFFXE', 'IBEDJICDDXD', 'JFDJFIHHAXA', 'FBCACGIGCXJ'
  ];
  const layout = col => col[0] + col.slice(1, 9).toLowerCase() + col[9] + col[10].toLowerCase();
  const reference = Object.freeze(columns.map(layout));

  // # 只有自动化测试会显式传入种子，便于复现。正常开局由浏览器逐次随机抽取。
  function randomSource(seed) {
    let x = seed >>> 0;
    return () => {
      x = (x + 0x6D2B79F5) >>> 0;
      let n = Math.imul(x ^ (x >>> 15), 1 | x);
      n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
      return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
    };
  }

  function generate(previousInitial, seed) {
    const random = seed === undefined ? Math.random : randomSource(seed);
    const deck = [...'ABCDEFGHIJ'.repeat(12)];

    // # Fisher–Yates 洗匀全部 120 张普通牌，明牌、暗牌和底牌均从同一副牌分发。
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    // # 若与上一局一模一样，交换两张不同的普通牌，不影响任何种类的张数。
    if (previousInitial && deck.join('') === previousInitial.join('').replaceAll('X', '').toUpperCase()) {
      const other = deck.findIndex(card => card !== deck[0]);
      [deck[0], deck[other]] = [deck[other], deck[0]];
    }

    // # 第 1 格留空，炸弹固定在第 11 格，余下十张保留洗牌得到的顺序。
    const initial = [];
    for (let i = 0; i < deck.length; i += 10) {
      initial.push(layout(deck.slice(i, i + 9).join('') + 'X' + deck[i + 9]));
    }
    return {initial};
  }

  return {reference, generate};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Deals;
