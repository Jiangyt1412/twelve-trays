// # 本局状态、音效开关、动画开关均只存在于当前页面内存。
const $ = View.byId;
const dialog = $('dialog');
const randomGame = previous => Engine.create(Deals.generate(previous).initial,'random');
let game = randomGame(), selected = null, quiet = false, toastTimer;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const draw = () => View.draw(game,selected);

function toast(message, ms=1800) {
  clearTimeout(toastTimer);
  $('toast').hidden = !message;
  $('toast').textContent = message;
  toastTimer = setTimeout(()=>$('toast').hidden=true,ms);
}

function setSound(on) {
  Sound.setEnabled(on);
  $('speaker').setAttribute('aria-pressed',String(on));
  $('speaker').title = on ? '关闭音效' : '开启音效';
  $('speaker').innerHTML = View.icon(on?'volume':'mute');
  if ($('sound')) $('sound').checked = on;
}

function select(i) {
  selected = i;
  draw();
  if (i!==null) {
    Sound.pick();
    $('live').textContent = View.positions[i].getAttribute('aria-label');
  }
}

function clear() {
  cancelTouch();
  View.finishMotion();
  if (selected!==null) select(null);
  toast('');
}

// # 点槽或道具区任意位置进入取牌状态。先按目标匹配暂存牌，再决定是否换选。
function intent(i) {
  const {state} = game;
  if (selected===i) return {pick:null};
  if (i>=12) {
    if (state.slots[i-12]) return {pick:i};
    if (i===18 || selected===null || selected>=12) {
      const first = state.slots.findIndex(Boolean);
      if (first<0) return {error:'道具区暂时没有牌'};
      return {pick:selected>=12 ? selected : first+12};
    }
  }
  const from = Engine.sourceFor(state,selected,i);
  if (Engine.canSelect(state,i,from)) return {pick:i};
  if (selected===null) return {error:'请先选择有牌的列'};
  return {from};
}

function play(i,touch) {
  if (dialog.open) return;
  View.finishMotion();
  if (Engine.won(game.state)) return outcome();
  toast('');
  const action = intent(i);
  if (action.error) return toast(action.error);
  if ('pick' in action) return select(action.pick);
  const {from} = action;
  const plan = Engine.plan(game.state,from,i);
  if (!plan.ok) return toast(plan.reason);
  const motion = !quiet && !reduced.matches && !!Element.prototype.animate;
  const rects = motion ? View.startRects(from,plan.count) : [];
  const result = Engine.move(game,from,i);
  if (!result.ok) return toast(result.reason);
  selected = null;
  draw();
  const state = game.state;
  const completed = i<12 && Engine.complete(state.cols[i]);
  Sound.move(result.flipped,completed,Engine.won(state),motion,touch);
  $('live').textContent = View.names[result.card]+' '+result.count+' 张已移至'+View.label(i)+
    (result.flipped?'，翻开一张问号牌，共 '+state.steps+' 步':'，未翻牌，步数不变');

  // # 搬牌已完成，动画不锁棋盘。只有结局弹窗需要等本次效果结束。
  const animation = motion && View.animate(from,i,result,rects,touch);
  if (Engine.won(state) || !Engine.hasMove(state)) {
    if (animation) animation.then(()=>{
      if (game.state===state && !dialog.open) outcome();
    });
    else outcome();
  }
}

const cancelTouch = bindBoard({
  play,dialog,restore:draw,
  preview(i) {
    View.finishMotion();
    // # 按住新图案时预览落点，松手才换选。滑开时仍可恢复原先选择。
    if (Engine.won(game.state)) return;
    const {pick} = intent(i);
    if (Number.isInteger(pick)) View.draw(game,pick);
  }
});
function closeDialog() { if (dialog.open) dialog.close(); }
function show(title,content) {
  clear();
  dialog.innerHTML = '<button class="close" aria-label="关闭">'+View.icon('close')+'</button>'+
    '<h2 id="dialogTitle">'+title+'</h2>'+content;
  dialog.querySelector('.close').onclick = closeDialog;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('.close').focus({preventScroll:true});
}

const button = (id,label,primary=false) => '<button id="'+id+'" class="btn'+(primary?' green':'')+'">'+label+'</button>';

// # 每次触发只还原一次翻牌，不打开步数选择框，不受搬牌动画影响。
function undo() {
  if (!game.history.length) return;
  clear();
  if (!Engine.undo(game)) return;
  closeDialog();
  draw();
  Sound.undo();
  const left = game.history.length;
  toast(left?'已退 1 步，还可连退 '+left+' 步。搬牌后结束撤回':'已退 1 步，本局撤回已结束',1550);
}

// # 明牌只控制可见性，不修改未解锁的牌、翻牌计数或撤回历史。
function toggleReveal() {
  cancelTouch();
  View.finishMotion();
  closeDialog();
  game.revealAll = !game.revealAll;
  draw();
  toast(game.revealAll?'明牌已开启，蓝底牌仍需逐张解锁':'明牌已关闭，已翻过的图案仍保留',1350);
}

function start(mode) {
  cancelTouch();
  View.finishMotion();
  const restart = mode==='restart', reference = mode==='reference';
  const title = restart?'重玩本局':reference?'切换到参考局':'新一局';
  const body = restart?'这局的牌序保持不变。':reference?'将从固定的参考局开始。':'120 张普通牌将重新洗牌，炸弹位置不变。';
  const change = () => {
    closeDialog();
    game = restart ? Engine.create(game.initial,game.kind) :
      reference ? Engine.create(Deals.reference) : randomGame(game.initial);
    selected = null;
    draw();
    toast(restart?'已恢复本局开局':reference?'已开启参考局':'新一局已就绪',1100);
  };
  if (game.state.steps>0) {
    show(title,'<p>'+body+'当前进度将清空，恢复一轮撤回，明牌关闭。</p><div class="actions">'+
      button('cancel','取消')+button('confirm',title,true)+'</div>');
    $('cancel').onclick = closeDialog;
    $('confirm').onclick = change;
  } else change();
}

// # 108 张问号都已翻开时，可能仍有未归位的牌。只按实际棋盘判断结局。
function outcome() {
  const win = Engine.won(game.state);
  if (!win && Engine.hasMove(game.state)) return;
  show(win?'全部收纳完成！':'暂时无路可走',
    (win?'<svg class="medal" aria-hidden="true"><use href="#card-B"/></svg><p>132 张牌各归其位，11 列全部整齐，道具区已清空。</p>':
      '<p>当前没有可行的搬法。可以查看明牌，'+(game.history.length?'或先撤回一步再试。':'也可以重玩或换局。')+'</p>')+
    '<div class="actions">'+button('view','查看棋盘')+(!win && game.history.length?button('backStep','撤回一步',true):'')+
    (!win?button('showAll',game.revealAll?'关闭明牌':'查看明牌'):'')+
    button('again','重玩本局')+button('another','新一局',win || !game.history.length)+'</div>');
  $('view').onclick = closeDialog;
  if ($('backStep')) $('backStep').onclick = undo;
  if ($('showAll')) $('showAll').onclick = toggleReveal;
  $('again').onclick = () => start('restart');
  $('another').onclick = () => start('new');
}

function help() {
  const line = (card,text) => '<div class="helpLine">'+View.image(card)+'<div>'+text+'</div></div>';
  show('怎么玩',
    line('B','<strong>整理 11 列</strong>　每列装满 12 张同类明牌，留一列空着，清空道具区就能通关。')+
    line('D','<strong>点两次搬牌</strong>　选一列，再点同类列或空列。只搬顶部相连的同类明牌，绿色数字表示能放几张。')+
    line('A','<strong>直接换选</strong>　选中小草后，直接点奶酪就能改选奶酪。暂存区也一样。再点已选的位置可取消。')+
    line('C','<strong>自动取牌</strong>　选列后点空槽存一张。取牌时点道具区任意位置，再点目标列，自动取出同类牌。放到空列时优先取点中的牌。')+
    line('back','<strong>翻问号才算一步</strong>　移走上方的牌会自动翻开一张。点「明牌」可随时看全部图案，蓝底牌仍需逐张解锁。')+
    line('F','<strong>逐步撤回</strong>　每点一次退一步，每局可连续退最多 5 步。期间的搬牌一并还原，翻过的图案保留。继续搬牌即结束这轮撤回。')+
    line('X','<strong>炸弹也要收好</strong>　炸弹不会爆炸。露出它不计步，移走它翻开底牌才计一步。')+
    '<p class="note">按 Esc 取消选择。按 ⌘ Z 或 Ctrl Z 撤回一步。重玩会恢复撤回机会，刷新即开新局。</p>');
}

function settings() {
  const current = game.kind==='reference'?'参考局':'随机局';
  show('游戏设置',
    '<div class="row"><span>当前牌局　<strong>'+current+'</strong></span>'+button('reference','参考局')+'</div>'+
    '<label class="row" for="sound">游戏音效<input id="sound" type="checkbox"></label>'+
    '<label class="row" for="reduce">减少动态效果<input id="reduce" type="checkbox"></label>'+
    '<p class="note">'+(reduced.matches?'已跟随系统减少动态效果。':'')+
    '随机局不保证有解。重玩保留本局牌序，刷新或重新打开会直接开新局。想玩有解的固定牌局，可选“参考局”。</p>');
  $('reference').onclick = () => start('reference');
  $('sound').checked = Sound.enabled;
  $('sound').onchange = event => setSound(event.target.checked);
  $('reduce').checked = quiet || reduced.matches;
  $('reduce').disabled = reduced.matches;
  $('reduce').onchange = event => { quiet = event.target.checked; };
}

$('undo').onclick = undo;
$('reveal').onclick = toggleReveal;
$('restart').onclick = () => start('restart');
$('new').onclick = () => start('new');
$('help').onclick = help;
$('speaker').onclick = () => setSound(!Sound.enabled);
$('settings').onclick = settings;
document.addEventListener('keydown',event=>{
  if (dialog.open) return;
  if ((event.ctrlKey||event.metaKey) && !event.shiftKey && event.key.toLowerCase()==='z') {
    event.preventDefault();
    if (!event.repeat) undo();
  } else if (event.key==='Escape') clear();
});
draw();
