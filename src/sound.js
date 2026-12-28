// # 音效取自内联的短 WAV。首帧绘制后准备音效，首次用户操作才播放，拒绝播放时游戏仍可正常运行。
const Sound = (() => {
  let enabled = true, context, output, samples;
  const active = new Set();

  function prepare() {
    if (!context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return false;
      context = new Audio();
      output = context.createGain();
      output.gain.value = 0.68;
      output.connect(context.destination);
      samples = {};
      for (const [key,base64] of Object.entries(soundData)) {
        const bytes = Uint8Array.from(atob(base64), ch => ch.charCodeAt(0));
        samples[key] = context.decodeAudioData(bytes.buffer).catch(() => null);
      }
    }
    return true;
  }

  // # 创建音频设备和解码可能阻塞首个触摸事件，移到页面已显示后的空闲时间。
  requestAnimationFrame(()=>{
    const warmup = () => {
      if (!enabled || context || document.hidden) return;
      try {
        if (prepare() && context.state==='running') context.suspend().catch(()=>{});
      } catch {
        // # 需要用户交互才能创建音频设备时，第一次操作仍可尝试开启。
      }
    };
    if (window.requestIdleCallback) window.requestIdleCallback(warmup,{timeout:250});
    else setTimeout(warmup,0);
  });

  // # 在同一条时间线上安排翻面、落点和列完成声，普通搬运不会触发翻牌音效。
  async function cue(name, volume, rate, delay = 0) {
    if (!enabled) return;
    try {
      if (!context) await new Promise(done=>requestAnimationFrame(()=>setTimeout(done,0)));
      if (!enabled || !prepare()) return;
      if (context.state !== 'running') context.resume().catch(()=>{});
      const start = context.currentTime + delay;
      const buffer = await samples[name];
      if (!enabled || !buffer) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      const gain = context.createGain();
      gain.gain.value = volume;
      source.connect(gain).connect(output);
      source.onended = () => {
        active.delete(source);
        source.disconnect();
        gain.disconnect();
      };
      active.add(source);
      source.start(Math.max(start,context.currentTime));
    } catch {
      // # 部分浏览器会禁用音频。不能让解码或播放失败打断移动与撤回。
    }
  }

  function setEnabled(on) {
    enabled = on;
    if (!on) {
      for (const source of active) source.stop();
    } else cue('tap',0.7,1);
  }

  function move(flipped, completed, won, motion, touch) {
    const land = motion ? (touch ? 0.075 : 0.265) : 0;
    cue('snap',0.78,0.86,land);
    if (flipped) cue('tap',0.62,1.26,land+(touch?0.048:0.082));
    if (won || completed) cue('bell',won ? 1.05 : 0.6,won ? 0.88 : 1.04,land+0.13);
  }
  return {
    get enabled() { return enabled; }, setEnabled, move,
    pick: () => cue('tap',0.46,1.11),
    undo: () => cue('tap',0.83,0.7)
  };
})();
