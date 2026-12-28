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

// # 先检查落点，再一次性完成搬运。只有翻开了问号，规则引擎才会增加步数和可撤回次数。
function play(i,touch) {
  if (dialog.open) return;
  View.finishMotion();
  if (Engine.won(game.state)) return outcome();
  toast('');
  if (selected===i) return select(null);
  if (selected===null) {
    if (!Engine.run(game.state,i)) return toast(i<12?'请先选择有牌的列':'请先选择要暂存的牌');
    return select(i);
  }
  const from = selected;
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
    if (selected===null && Engine.run(game.state,i) && !Engine.won(game.state)) {
      View.draw(game,i);
    }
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

// # 按钮、快捷键和无路提示共用同一个入口。预选步数和关闭弹窗均不消耗机会。
function undo() {
  if (!game.history.length) return;
  let depth = game.history.length;
  const choices = game.history.map((_,i) =>
    '<button class="btn" data-depth="'+(i+1)+'">'+(i+1)+' 步</button>').join('');
  show('撤回几步？',
    '<p>每局只能撤回 <strong>1 次</strong>，最多 <strong>5 步</strong>。只计算翻开的问号，期间的搬牌和暂存也会一起还原。</p>'+
    '<div class="depths" role="group" aria-label="选择撤回步数">'+choices+'</div>'+
    '<div class="rewind" aria-live="polite">'+View.icon('steps')+'翻牌数 <b>'+game.state.steps+'</b>'+
    '<span aria-label="回到">→</span><strong id="targetSteps"></strong></div>'+
    '<div class="actions">'+button('cancelUndo','取消')+button('confirmUndo','确认撤回',true)+'</div>');
  const options = dialog.querySelectorAll('[data-depth]');
  function choose(n) {
    depth = n;
    for (const option of options) {
      option.setAttribute('aria-pressed',String(Number(option.dataset.depth)===depth));
    }
    $('targetSteps').textContent = game.state.steps-depth;
    $('confirmUndo').textContent = '确认撤回 '+depth+' 步';
  }
  for (const option of options) option.onclick = () => choose(Number(option.dataset.depth));
  choose(depth);
  $('cancelUndo').onclick = closeDialog;
  $('confirmUndo').onclick = () => {
    if (!dialog.open || !Engine.undo(game,depth)) return;
    closeDialog();
    draw();
    Sound.undo();
    toast('已撤回 '+depth+' 步，本局撤回机会已用完');
  };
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
    show(title,'<p>'+body+'当前进度将清空，撤回机会恢复为 1 次。</p><div class="actions">'+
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
      '<p>现在没有可以搬动、暂存或取回的牌。'+(game.history.length?'本局还可撤回 1 次，最多退回 '+game.history.length+' 步。':'本局撤回机会已用完，可以重玩或换局。')+'</p>')+
    '<div class="actions">'+button('view','查看棋盘')+(!win && game.history.length?button('backStep','撤回',true):'')+
    button('again','重玩本局')+button('another','新一局',win || !game.history.length)+'</div>');
  $('view').onclick = closeDialog;
  if ($('backStep')) $('backStep').onclick = undo;
  $('again').onclick = () => start('restart');
  $('another').onclick = () => start('new');
}

function help() {
  const line = (card,text) => '<div class="helpLine">'+View.image(card)+'<div>'+text+'</div></div>';
  show('怎么玩',
    line('B','<strong>整理 11 列</strong>　每列装满 12 张同类明牌，留一列空着，清空道具区就能通关。')+
    line('D','<strong>点两次搬牌</strong>　选一列，再点同类列或空列。只搬顶部相连的同类明牌，绿色数字表示能放几张。')+
    line('C','<strong>灵活暂存</strong>　选列后点空槽，只存一张。点任意有牌的槽，再点合适的列就能取回。')+
    line('back','<strong>翻问号才算一步</strong>　露出的问号自动翻开一张。只挪明牌不计步。')+
    line('F','<strong>每局只能撤回一次</strong>　可选最近 1 至 5 步，期间的搬牌也会还原。即使只退 1 步，确认后本局也不能再撤回。取消不消耗机会。')+
    line('X','<strong>炸弹也要收好</strong>　炸弹不会爆炸。露出它不计步，移走它翻开底牌才计一步。')+
    '<p class="note">再点原列或按 Esc 取消。按 ⌘ Z 或 Ctrl Z 选择撤回步数。重玩会重置撤回机会，刷新即开新局。</p>');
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
