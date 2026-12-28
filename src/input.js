// # 输入、弹窗和自动存档。一次搬运只调用一次正式规则，动画期间不接受新的搬运。
const $ = View.byId;
const dialog = $('dialog');
const kindName = kind => kind === 'reference' ? '参考局' : '随机局';
const fresh = () => Engine.create(Deals.reference);
let game, selected = null, busy = false, canSave = true, toastTimer;
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let quiet = false, lastWin = 0;
// # 只记本浏览器最近一次实际走完的步数。读档或打开胜局不会刷新个人记录。
try {
  const stored = Number(localStorage.getItem('twelve-trays.lastWin'));
  if (Number.isSafeInteger(stored) && stored > 0) lastWin = stored;
} catch {}
try { quiet = localStorage.getItem('twelve-trays.reduce')==='1'; } catch {}
const draw = () => View.draw(game,selected);
function toast(message, ms=1800) {
  clearTimeout(toastTimer);
  $('toast').hidden = !message;
  $('toast').textContent = message;
  toastTimer = setTimeout(()=>$('toast').hidden=true,ms);
}
function save() {
  const previous = canSave;
  canSave = Saves.save(game);
  if (previous && !canSave) toast('自动保存不可用，可在设置中导出存档',4000);
}
function select(i) {
  selected = i;
  draw();
  if (i!==null) $('live').textContent = View.positions[i].getAttribute('aria-label');
}
function clear() {
  if (selected!==null) select(null);
  toast('');
}
function undo() {
  if (busy || !Engine.undo(game)) return;
  selected = null;
  save();
  draw();
  $('live').textContent = '已撤回，当前 '+game.state.steps+' 步';
  toast('');
}
async function play(i) {
  if (busy || dialog.open) return;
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
  const motion = !quiet && !reduced.matches;
  const rects = motion ? View.startRects(from,plan.count) : [];
  busy = true;
  try {
    const result = Engine.move(game,from,i);
    if (!result.ok) return toast(result.reason);
    selected = null;
    save();
    draw();
    $('live').textContent = View.names[result.card]+' '+result.count+' 张已移至'+View.label(i)+'，共 '+game.state.steps+' 步';
    if (Engine.won(game.state)) {
      lastWin = game.state.steps;
      try { localStorage.setItem('twelve-trays.lastWin',String(lastWin)); } catch {}
    }
    if (motion) await View.animate(from,i,result,rects);
  } finally {
    busy = false;
  }
  outcome();
}
View.positions.forEach((button,i)=>button.addEventListener('click',()=>play(i)));
function closeDialog() { if (dialog.open) dialog.close(); }
function show(title, content) {
  clear();
  dialog.innerHTML = '<button class="close" aria-label="关闭">'+View.icon('close')+'</button>'+
    '<h2 id="dialogTitle">'+title+'</h2>'+content;
  dialog.querySelector('.close').onclick = closeDialog;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('.close').focus({preventScroll:true});
}
const button = (id,label,primary=false) => '<button id="'+id+'" class="btn'+(primary?' green':'')+'">'+label+'</button>';
function confirmChange(title,body,caption,action) {
  show(title, '<p>'+body+'</p><div class="actions">'+button('cancel','取消')+button('confirm',caption,true)+'</div>');
  $('cancel').onclick = closeDialog;
  $('confirm').onclick = () => { closeDialog(); action(); };
}
function replace(next) {
  game = next;
  selected = null;
  draw();
  save();
  outcome();
}
function start(mode) {
  if (busy) return;
  const restart = mode==='restart', reference = mode==='reference';
  const title = restart?'重玩本局':reference?'切换到参考局':'新一局';
  const body = restart?'牌序和暗牌位置保持不变。':reference?'将重新开始固定的参考局。':'将为你生成一局新的可解牌局。';
  const change = () => {
    closeDialog();
    try {
      const next = restart ? Engine.create(game.initial,game.kind) :
        reference ? fresh() : Engine.create(Deals.generate(game.initial).initial,'random');
      replace(next);
      toast(restart?'已恢复本局开局':reference?'已开启参考局':'新一局已就绪');
    } catch (e) { toast(e.message,3500); }
  };
  if (game.state.steps) {
    confirmChange(title,body+'当前 '+game.state.steps+' 步进度和撤回记录将被替换。',title,change);
  } else change();
}
function outcome() {
  const win = Engine.won(game.state);
  if (!win && Engine.hasMove(game.state)) return;
  const count = game.state.steps;
  show(win?'全部收纳完成！':'暂时无路可走',
    (win?'<svg class="medal" aria-hidden="true"><use href="#card-B"/></svg><p>11 列全部归位，道具区已清空。本局用了 <strong>'+count+' 步</strong>。</p>':
      '<p>当前没有合法的搬运、存入或取回操作。'+(game.history.length?'可以撤回上一步，再试试其他放法。':'撤回次数已用完，可以重玩或换局。')+'</p>')+
    '<div class="actions">'+button('view','查看棋盘')+(!win && game.history.length?button('backStep','撤回',true):'')+
    button('again','重玩本局')+button('another','新一局',win || !game.history.length)+'</div>');
  $('view').onclick = closeDialog;
  if ($('backStep')) $('backStep').onclick = () => { closeDialog(); undo(); };
  $('again').onclick = () => start('restart');
  $('another').onclick = () => start('new');
}
function help() {
  if (busy) return;
  const line = (card,text) => '<div class="helpLine">'+View.image(card)+'<div>'+text+'</div></div>';
  show('怎么玩',
    line('B','<strong>整理 11 列</strong>　每列装满 12 张同类明牌，留一列空着，清空道具区就能通关。')+
    line('D','<strong>点两次搬牌</strong>　选一列，再点同类列或空列。只搬顶部相连的同类明牌，绿色数字表示能放几张。')+
    line('back','<strong>露出就翻开</strong>　每次只翻开新露出的那一张。即便同类，也要等下次才能移动。')+
    line('X','<strong>炸弹也要收好</strong>　炸弹不会爆炸。上面的牌搬完才能移动它，搬走后才能翻开底牌。')+
    line('C','<strong>灵活暂存</strong>　选列后点空槽，只存一张。点任意已占用槽，再点棋盘就能取回。')+
    '<p class="note">再点原列或按 Esc 取消。按 ⌘ Z 或 Ctrl Z 撤回，最多保留最近 5 步。设置中可切换参考局或导出存档。</p>');
}
function settings() {
  if (busy) return;
  show('设置与存档',
    '<div class="row"><span>当前牌局　<strong>'+kindName(game.kind)+'</strong></span>'+button('reference','参考局')+'</div>'+
    (lastWin ? '<p id="record">上次通关用了 <strong>'+lastWin+' 步</strong></p>' : '')+
    '<label class="row" for="reduce">减少动态效果<input id="reduce" type="checkbox"></label>'+
    '<p class="note">'+(reduced.matches?'已跟随系统减少动态效果。':'')+
    (canSave?'进度自动保存在本浏览器。':'本浏览器无法自动保存，请及时导出存档。')+'网页、离线文件或其他浏览器之间，可用存档转移进度。</p>'+
    '<div class="actions">'+button('export',View.icon('save')+'导出存档',true)+button('import',View.icon('open')+'导入存档')+'</div>'+
    '<input id="importFile" type="file" accept=".json,application/json" hidden>');
  $('reference').onclick = () => start('reference');
  $('reduce').checked = quiet || reduced.matches;
  $('reduce').disabled = reduced.matches;
  $('reduce').onchange = event => {
    quiet = event.target.checked;
    try { localStorage.setItem('twelve-trays.reduce',quiet?'1':'0'); } catch {}
  };
  $('export').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([Saves.encode(game)],{type:'application/json'}));
    a.download = '十二列收纳铺-'+kindName(game.kind)+'-'+game.state.steps+'步.save.json';
    dialog.append(a);
    a.click();
    a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  };
  $('import').onclick = () => $('importFile').click();
  $('importFile').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size>65536) throw new Error('文件过大，请选择游戏导出的 JSON 存档');
      const next = Saves.decode(await file.text());
      if (!dialog.open || !event.target.isConnected) return;
      confirmChange('导入存档','将用存档中的'+kindName(next.kind)+'（'+next.state.steps+' 步）替换当前牌局和撤回记录。','确认导入',()=>replace(next));
    } catch (e) {
      closeDialog();
      toast(e.message,3500);
    }
  };
}
$('undo').onclick = undo;
$('restart').onclick = () => start('restart');
$('new').onclick = () => start('new');
$('help').onclick = help;
$('settings').onclick = settings;
document.addEventListener('keydown',event=>{
  if (dialog.open) return;
  if ((event.ctrlKey||event.metaKey) && !event.shiftKey && event.key.toLowerCase()==='z') {
    event.preventDefault();
    if (!event.repeat) undo();
  } else if (event.key==='Escape') clear();
});
try {
  game = Saves.load() || fresh();
  save();
} catch (e) {
  game = fresh();
  toast('未能恢复存档，已打开参考局。'+e.message,5000);
}
draw();
outcome();
