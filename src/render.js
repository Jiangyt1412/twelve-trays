// # 渲染层绝不把暗牌内容写入 DOM、悬停提示或无障碍名称。
const View = (() => {
  const names = {A:'小草',B:'小羊',C:'奶酪',D:'草莓',E:'南瓜',F:'牛奶',G:'薯条',H:'大葱',I:'葡萄',J:'蓝莓',X:'炸弹'};
  const byId = id => document.getElementById(id);
  const icon = id => '<svg class="icon" aria-hidden="true"><use href="#ic-' + id + '"/></svg>';
  const image = id => '<svg aria-hidden="true"><use href="#card-' + id + '"/></svg>';
  const positions = Array.from({length:18},(_,i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.pos = i;
    byId(i<12?'columns':'slots').append(button);
    return button;
  });
  function tile(card, cls='') {
    const base = 'cell ' + cls;
    if (!card) return '<span class="'+base+' empty"></span>';
    if (!names[card]) return '<span class="'+base+' tile back" aria-label="暗牌" title="暗牌">'+image('back')+'</span>';
    return '<span class="'+base+' tile" data-card="'+card+'" title="'+names[card]+'">'+image(card)+'</span>';
  }
  const preview = count => '<span class="preview">'+count+' 张</span>';
  const top = i => positions[i].querySelector('.front');
  const label = i => i<12 ? '第 '+(i+1)+' 列' : '道具区第 '+(i-11)+' 槽';

  function draw(game, selected) {
    const {state,history} = game;
    byId('steps').textContent = state.steps;
    byId('completed').textContent = state.cols.filter(Engine.complete).length;
    byId('undo').disabled = !history.length;
    byId('left').textContent = history.length;
    byId('undo').setAttribute('aria-label','撤回，还可撤回 '+history.length+' 次翻牌');
    positions.forEach((el,i) => {
      const chosen = selected === i;
      const count = selected === null ? 0 : Engine.plan(state,selected,i).count;
      const run = Engine.run(state,i);
      let word = label(i);
      el.className = 'place '+(i<12?'col':'slot')+(chosen?' selected':'')+(count?' target':'');
      if (i<12) {
        const col = state.cols[i], finished = Engine.complete(col);
        const empty = 12-col.length;
        let html = '<span class="number">'+(i+1)+(finished?icon('check'):'')+'</span><span class="track">';
        for (let j=0; j<empty; j++) {
          html += '<span class="cell empty'+(j>=empty-count?' landing':'')+'">'+
            (j===empty-1 && count ? preview(count):'')+'</span>';
        }
        for (let j=0; j<col.length; j++) {
          html += tile(col[j], (j===0?'front ':'')+(chosen && j<run?'picked':''));
        }
        el.innerHTML = html+'</span>';
        word += col ? '，顶部'+names[col[0]]+' '+run+' 张，空位 '+empty+' 个':'，空列';
        if (finished) word += '，已完成';
      } else {
        const card = state.slots[i-12];
        word += card?'，'+names[card]:'，空槽';
        el.innerHTML = card ? tile(card,'front '+(chosen?'picked':'')) :
          '<span class="slotWell">'+icon('plus')+(count?preview(count):'')+'</span>';
      }
      if (chosen) word += '，已选中，再次点击取消';
      if (count) word += '，可移入 '+count+' 张';
      el.setAttribute('aria-label', word);
      el.setAttribute('aria-pressed', String(chosen));
    });
  }

  // # 起点取自旧棋盘。先画新棋盘并遮住落点，再让磁贴沿短弧线飞过去。
  const startRects = (from,count) => Array.from(positions[from].querySelectorAll('.tile'))
    .slice(0,count).map(el=>el.getBoundingClientRect());
  async function animate(from,to,result,rects) {
    if (!Element.prototype.animate || !rects.length) return;
    const {card,count,flipped} = result;
    const landing = Array.from(positions[to].querySelectorAll('.tile')).slice(0,count);
    const pending = [];
    const ghosts = [];
    const flip = flipped ? top(from) : null;
    try {
      landing.forEach((el,j)=>{
        const start = rects[j], end = el.getBoundingClientRect();
        const fly = document.createElement('div');
        fly.className = 'flying';
        fly.setAttribute('aria-hidden','true');
        fly.innerHTML = image(card)+(j===0?'<strong>×'+count+'</strong>':'');
        Object.assign(fly.style,{left:end.left+'px',top:end.top+'px',width:end.width+'px',height:end.height+'px',zIndex:30-j});
        document.body.append(fly);
        ghosts.push(fly);
        el.style.visibility = 'hidden';
        const x = start.left-end.left, y = start.top-end.top;
        const lift = Math.min(42,start.top*.28);
        pending.push(fly.animate([
          {transform:'translate('+x+'px,'+y+'px) scale('+start.width/end.width+','+start.height/end.height+')'},
          {transform:'translate('+x*.5+'px,'+(y*.5-lift)+'px) scale(1.06)'},
          {transform:'none'}
        ],{duration:320,easing:'ease-in-out',fill:'both'}).finished);
      });
      if (flip) {
        const cover = document.createElement('span');
        cover.innerHTML = tile('a');
        const back = cover.firstChild;
        back.style.cssText = 'position:absolute;inset:0';
        flip.parentNode.append(back);
        // # 锁定暗牌在原格位置。
        back.style.top = flip.offsetTop+'px';
        back.style.left = flip.offsetLeft+'px';
        back.style.width = flip.offsetWidth+'px';
        back.style.height = flip.offsetHeight+'px';
        ghosts.push(back);
        pending.push(back.animate([{transform:'scaleX(1)'},{transform:'scaleX(0)'}],{delay:170,duration:115,fill:'both'}).finished);
        pending.push(flip.animate([{transform:'scaleX(0)'},{transform:'scaleX(1)'}],{delay:285,duration:130,easing:'ease-out',fill:'backwards'}).finished);
      }
      await Promise.allSettled(pending);
    } finally {
      ghosts.forEach(node=>node.remove());
      landing.forEach(node=>node.style.visibility='');
    }
  }
  return {draw,icon,image,positions,label,names,startRects,animate,byId};
})();
