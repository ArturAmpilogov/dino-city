// Short mono cues generated on demand and cached at their native sample rate.
const rate = 24000;
export function synthesize(cue) {
  const roar = cue === "roar";
  const small = cue === "scooter";
  const duration = roar ? 1.13 : small ? 0.29 : 0.39;
  const samples = new Float32Array(Math.ceil(duration * rate));
  let seed = 8419,
    phase = 0,
    filtered = 0,
    fast = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate,
      u = t / duration;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    filtered += 0.055 * (noise - filtered);
    fast += 0.38 * (noise - fast);
    const edge = Math.min(1, t / 0.009, (duration - t) / 0.024);
    if (roar) {
      const pitch =
        54 +
        32 * Math.sin(Math.PI * u) +
        5 * Math.sin(51 * t) +
        2 * Math.sin(103 * t);
      phase += (2 * Math.PI * pitch) / rate;
      const throat =
        Math.sin(phase) +
        0.52 * Math.sin(2 * phase + 0.4) +
        0.24 * Math.sin(4 * phase) +
        0.15 * Math.sin(7 * phase);
      const breath = filtered * 3.1 + 0.33 * (fast - filtered);
      samples[i] =
        0.61 *
        edge *
        Math.sin(Math.PI * u) ** 0.67 *
        Math.tanh((0.84 * throat + breath) * (1 + 0.16 * Math.sin(81 * t)));
    } else {
      phase +=
        (2 * Math.PI * (small ? 101 : 47 + 82 * Math.exp(-31 * t))) / rate;
      const thump = 0.72 * Math.sin(phase) * Math.exp(-17 * t);
      const crunch =
        (fast - filtered) * Math.exp(-11 * t) * (1 + 0.65 * Math.sin(116 * t));
      const metal =
        0.2 *
        Math.sin(2 * Math.PI * (small ? 617 : 347) * t) *
        Math.exp(-15 * t);
      samples[i] = edge * Math.tanh(thump + crunch + metal) * 0.77;
    }
  }
  return samples;
}

export function introAudio(button, invited) {
  const Context = window.AudioContext || window.webkitAudioContext;
  let context,
    master,
    enabled = !invited,
    nextCue = 0;
  const buffers = new Map(),
    voices = new Set(),
    times = [0.275, 0.495, 0.59];
  function label() {
    button.textContent = enabled ? "Mute sound" : "Enable sound";
    button.setAttribute("aria-pressed", String(enabled));
  }
  function stop() {
    if (!context) return;
    for (const voice of voices) {
      const now = context.currentTime;
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, 0.004);
      voice.source.stop(now + 0.02);
    }
    voices.clear();
  }
  function unlock() {
    if (!enabled || !Context) return;
    try {
      if (!context) {
        context = new Context();
        master = context.createGain();
        master.gain.value = 0.48;
        master.connect(context.destination);
      }
      if (context.state !== "running")
        context.resume().catch(() => {
          enabled = false;
          label();
        });
    } catch {
      enabled = false;
      label();
    }
  }
  button.hidden = !Context;
  button.onclick = () => {
    enabled = !enabled;
    label();
    if (enabled) unlock();
    else stop();
  };
  label();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
  });
  window.addEventListener("pagehide", stop);
  function play(name, pitch) {
    if (!buffers.has(name)) {
      const data = synthesize(name),
        buffer = context.createBuffer(1, data.length, rate);
      buffer.copyToChannel(data, 0);
      buffers.set(name, buffer);
    }
    const source = context.createBufferSource(),
      gain = context.createGain();
    source.buffer = buffers.get(name);
    source.playbackRate.value = pitch;
    source.connect(gain).connect(master);
    const voice = { source, gain };
    voices.add(voice);
    source.onended = () => {
      voices.delete(voice);
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  }
  return {
    unlock,
    reset() {
      stop();
      nextCue = 0;
    },
    update(progress, prop) {
      while (nextCue < times.length && progress >= times[nextCue]) {
        const index = nextCue++;
        if (
          progress - times[index] > 0.08 ||
          !enabled ||
          context?.state !== "running" ||
          document.hidden
        )
          continue;
        play(index === 2 ? "roar" : prop, index === 1 ? 0.89 : 1);
      }
    },
  };
}
