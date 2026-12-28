// # 保留固定牌格，选中和落点预览只改变相关样式。暗牌内容不会写到 DOM 中。
const View = (() => {
  const names = {A:'小草',B:'小羊',C:'奶酪',D:'草莓',E:'南瓜',F:'牛奶',G:'薯条',H:'大葱',I:'葡萄',J:'蓝莓',X:'炸弹'};
  const byId = id => document.getElementById(id);
  const icon = id => '<svg class="icon" aria-hidden="true"><use href="#ic-' + id + '"/></svg>';
  const image = id => '<svg aria-hidden="true"><use href="#card-' + id + '"/></svg>';
  const label = i => i<12 ? '第 '+(i+1)+' 列' : '道具区第 '+(i-11)+' 槽';
  const span = (parent,cls) => {
    const el = document.createElement('span');
    el.className = cls;
    parent.append(el);
    return el;
  };
  const places = Array.from({length:18},(_,i) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'place '+(i<12?'col':'slot');
    el.dataset.pos = i;
    byId(i<12?'columns':'slots').append(el);
    const number = i<12 ? span(el,'number') : null;
    const track = i<12 ? span(el,'track') : el;
    const cells = Array.from({length:i<12?12:1},()=>span(track,''));
    const preview = document.createElement('span');
    preview.className = 'preview';
    return {el,number,cells,preview,faces:[],offset:0};
  });
  const positions = places.map(p=>p.el);
  const front = (i,n) => {
    const p = places[i];
    return p.cells.slice(p.offset,p.offset+n);
  };

  function face(cell,card,slot) {
    cell.removeAttribute('aria-label');
    cell.removeAttribute('data-card');
    cell.removeAttribute('title');
    if (!card) {
      cell.className = slot?'slotWell':'cell empty';
      cell.innerHTML = slot?icon('plus'):'';
    } else if (card==='?') {
      cell.className = 'cell tile back';
      cell.title = '暗牌';
      cell.setAttribute('aria-label','暗牌');
      cell.innerHTML = image('back');
    } else {
      cell.className = 'cell tile';
      cell.title = names[card];
      cell.dataset.card = card;
      cell.innerHTML = image(card);
    }
  }

  // # 相同牌面沿用已有 SVG。纯点选时连牌面也无需重绘。
  function drawPlace(state,selected,p,i) {
    const slot = i>=12, chosen = selected===i;
    const count = selected===null ? 0 : Engine.plan(state,selected,i).count;
    const cards = slot ? state.slots[i-12] || '' : state.cols[i];
    if (p.cards===cards && p.chosen===chosen && p.count===count) return;
    const {el,cells,number,preview} = p;
    const run = Engine.run(state,i);
    const finished = !slot && Engine.complete(cards);
    const offset = slot?0:12-cards.length;
    preview.remove();
    if (p.cards!==cards) {
      if (number && p.finished!==finished) number.innerHTML = (i+1)+(finished?icon('check'):'');
      for (let j=0;j<cells.length;j++) {
        const raw = cards[j-offset];
        const visible = !raw?'':names[raw]?raw:'?';
        if (p.faces[j]!==visible) {
          face(cells[j],visible,slot);
          p.faces[j] = visible;
        }
        cells[j].classList.toggle('front',j===offset && !!raw);
      }
    }
    if (!slot && (chosen || p.chosen || count || p.count)) {
      for (let j=0;j<cells.length;j++) {
        cells[j].classList.toggle('picked',chosen && j>=offset && j<offset+run);
        cells[j].classList.toggle('landing',j<offset && j>=offset-count);
      }
    }
    if (slot) cells[0].classList.toggle('picked',chosen);
    if (count) {
      preview.textContent = count+' 张';
      cells[slot?0:offset-1].append(preview);
    }
    el.classList.toggle('selected',chosen);
    el.classList.toggle('target',!!count);
    let word = label(i);
    if (slot) word += cards?'，'+names[cards]:'，空槽';
    else word += cards?'，顶部'+names[cards[0]]+' '+run+' 张，空位 '+offset+' 个':'，空列';
    if (finished) word += '，已完成';
    if (chosen) word += '，已选中，再次点击取消';
    if (count) word += '，可移入 '+count+' 张';
    el.setAttribute('aria-label',word);
    el.setAttribute('aria-pressed',String(chosen));
    Object.assign(p,{cards,chosen,count,finished,offset});
  }

  let lastState;
  function draw(game,selected) {
    const {state,history} = game;
    if (lastState!==state) {
      byId('steps').textContent = state.steps;
      byId('completed').textContent = state.cols.filter(Engine.complete).length;
      // # 徽标只表示剩余机会。可选的翻牌步数在确认框里显示。
      const undo = byId('undo');
      const hint = game.undoUsed ? '本局撤回机会已用完' :
        history.length ? '本局剩 1 次，可退回最多 '+history.length+' 步（Ctrl / ⌘ + Z）' :
        '本局剩 1 次，翻开问号后可使用';
      undo.disabled = !history.length;
      byId('left').textContent = game.undoUsed ? '0' : '1';
      undo.title = hint;
      undo.setAttribute('aria-label','撤回，'+hint);
      lastState = state;
    }
    places.forEach((p,i)=>drawPlace(state,selected,p,i));
  }

  // # 动画只影响显示。后续输入可随时结束当前动画，立即使用已经结算的棋盘。
  let clearMotion = null;
  const finishMotion = () => clearMotion?.();
  const startRects = (from,count) => front(from,count).map(el=>el.getBoundingClientRect());
  function animate(from,to,result,rects,touch) {
    const {count,flipped} = result;
    const landing = front(to,count);
    const ends = landing.map(el=>el.getBoundingClientRect());
    const flip = flipped ? front(from,1)[0] : null;
    const motions = [];
    let back;
    const badge = document.createElement('strong');
    badge.textContent = '×'+count;
    badge.setAttribute('aria-hidden','true');
    const clean = () => {
      if (clearMotion!==clean) return;
      clearMotion = null;
      for (const motion of motions) motion.cancel();
      landing.forEach(el=>el.classList.remove('flying'));
      badge.remove();
      back?.remove();
    };
    clearMotion = clean;
    // # 在落点牌格上直接平移，无需创建整叠额外图标。所有位置在写样式前已一次读完。
    try {
      landing[0].append(badge);
      landing.forEach((el,j)=>{
        const start = rects[j], end = ends[j];
        const x = start.left-end.left, y = start.top-end.top;
        const lift = Math.min(touch?12:40,start.top*.25);
        el.classList.add('flying');
        motions.push(el.animate([
          {transform:'translate('+x+'px,'+y+'px) scale('+start.width/end.width+','+start.height/end.height+')'},
          {transform:'translate('+x*.5+'px,'+(y*.5-lift)+'px) scale(1.04)'},
          {transform:'none'}
        ],{duration:touch?120:300,easing:touch?'ease-out':'ease-in-out',fill:'both'}));
      });
      if (flip) {
        // # 翻面时复用当前格，短暂显示牌背。新触摸立即停止视觉效果并露出明牌。
        back = span(flip,'flipBack tile back');
        back.innerHTML = image('back');
        back.setAttribute('aria-hidden','true');
        const turn = touch?62:163;
        motions.push(back.animate([{opacity:1},{opacity:0}],{duration:1,delay:turn,fill:'both'}));
        motions.push(flip.animate([
          {transform:'scaleX(1)'},{transform:'scaleX(0.025)',offset:0.5},{transform:'scaleX(1)'}
        ],{duration:turn*2,easing:'linear',fill:'both'}));
      }
    } catch {
      // # 不支持某项动画的浏览器直接显示结算结果。
      clean();
    }
    return Promise.allSettled(motions.map(m=>m.finished)).then(clean);
  }
  return {draw,icon,image,positions,label,names,startRects,animate,finishMotion,byId};
})();
