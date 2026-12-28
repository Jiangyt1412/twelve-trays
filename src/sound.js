// # 音效取自内联的短 WAV。首次用户操作才初始化音频，拒绝播放时游戏仍可正常运行。
const Sound = (() => {
  let enabled = true, context, output, samples;
  const active = new Set();

  function ready() {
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
    if (context.state !== 'running') context.resume().catch(() => {});
    return true;
  }

  // # 在同一条时间线上安排翻面、落点和列完成声，普通搬运不会触发翻牌音效。
  async function cue(name, volume, rate, delay = 0) {
    if (!enabled) return;
    try {
      if (!ready()) return;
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

  function move(flipped, completed, won, motion) {
    const land = motion ? 0.29 : 0;
    cue('snap',0.78,0.86,land);
    if (flipped) cue('tap',0.62,1.26,land+0.082);
    if (won || completed) cue('bell',won ? 1.05 : 0.6,won ? 0.88 : 1.04,land+0.13);
  }
  return {
    get enabled() { return enabled; }, setEnabled, move,
    pick: () => cue('tap',0.46,1.11),
    undo: () => cue('tap',0.83,0.7)
  };
})();
