// # 触屏按下即预览，松手才执行。浏览器在触摸后补发的 click 不会再结算一次。
function bindBoard({preview, restore, play, dialog}) {
  let held = null;
  let direct = false;
  const isTouch = e => e.pointerType==='touch' || e.pointerType==='pen';

  function cancel() {
    if (!held) return;
    held.button.classList.remove('pressing');
    held = null;
    restore();
  }

  // # 同一指针允许少许抖动。明显滑动、浏览器接管手势或多指缩放均不搬牌。
  function moved(e) {
    return Math.hypot(e.clientX-held.x,e.clientY-held.y)>16;
  }
  document.addEventListener('pointerdown',e=>{
    direct = isTouch(e);
    if (held) {
      cancel();
      return;
    }
    if (!direct || !e.isPrimary || e.button!==0 || dialog.open) return;
    const button = e.target.closest('.place');
    if (!button) return;
    const i = Number(button.dataset.pos);
    held = {id:e.pointerId,button,i,x:e.clientX,y:e.clientY};
    button.classList.add('pressing');
    preview(i);
  },{passive:true,capture:true});
  document.addEventListener('pointermove',e=>{
    if (held?.id===e.pointerId && moved(e)) cancel();
  },{passive:true});
  document.addEventListener('pointercancel',e=>{
    if (held?.id===e.pointerId) cancel();
  });
  document.addEventListener('pointerup',e=>{
    if (held?.id!==e.pointerId) return;
    if (moved(e) || dialog.open) return cancel();
    const {button,i} = held;
    held = null;
    button.classList.remove('pressing');
    play(i,true);
  });
  window.addEventListener('blur',cancel);
  document.addEventListener('visibilitychange',cancel);
  View.positions.forEach((button,i)=>{
    button.addEventListener('click',e=>{
      // # 保留鼠标、键盘、辅助技术触发的原生点击，不设全局去抖时间。
      if (e.detail!==0 && (direct || isTouch(e))) return;
      cancel();
      play(i,false);
    });
  });
  return cancel;
}
