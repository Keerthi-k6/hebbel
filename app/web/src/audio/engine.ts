import {
  C5,
  CHORD,
  CHORD_DECAY,
  type ChordTier,
  HALL_LADDER,
  LADDER,
  PALETTES,
  type Palette,
  type StyleName,
  VOICES,
  type VoiceName,
} from "./palettes";

/** Cue payloads, already validated by the controller. */
export type EnginePlay =
  | { name: "neuron"; index: number; tier: string; pan: number }
  | { name: "chord"; tier: ChordTier }
  | { name: "deadend" }
  | { name: "lost" }
  | { name: "whoosh"; duration: number }
  | { name: "boing"; gain: number }
  | { name: "voice"; voice: VoiceName; gain: number };

export interface Engine {
  /** The output node, so a style change can disconnect the old engine. */
  out: AudioNode;
  /** Schedules a cue at time `t` (context seconds). Returns the start time actually used. */
  play(cue: EnginePlay, t: number): number;
  /** Stops everything still scheduled or playing at `t` (context seconds): the skip cut. */
  cut(t: number): void;
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

/** Small seeded generator so the noise and reverb are the same every run. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function seededNoise(c: AudioContext, secs: number, seed: number): AudioBuffer {
  const n = Math.max(1, Math.floor(c.sampleRate * secs));
  const b = c.createBuffer(1, n, c.sampleRate);
  const d = b.getChannelData(0);
  const r = seeded(seed);
  for (let i = 0; i < n; i++) d[i] = r() * 2 - 1;
  return b;
}

function makeImpulse(
  c: AudioContext,
  secs: number,
  decay: number,
): AudioBuffer {
  const n = Math.max(1, Math.floor(c.sampleRate * secs));
  const b = c.createBuffer(2, n, c.sampleRate);
  const r = seeded(777);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < n; i++) d[i] = (r() * 2 - 1) * (1 - i / n) ** decay;
  }
  return b;
}

/**
 * One engine per audio context.
 * Chain: voice, stereo pan, bus, high-pass 280 Hz, low-pass (per style), compressor as limiter, out.
 * The bus also feeds a reverb send, a convolver with an impulse made in code, back into the high-pass.
 * Phone speakers have almost no bass, so every cue lives between about 400 Hz and 4 kHz.
 */
export function makeEngine(c: AudioContext, style: StyleName): Engine {
  const P: Palette = PALETTES[style];
  const bus = c.createGain();
  const hp = c.createBiquadFilter();
  hp.type = "highpass";
  hp.frequency.value = 280;
  hp.Q.value = 0.7;
  const lp = c.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = P.lp;
  lp.Q.value = 0.5;
  const comp = c.createDynamicsCompressor();
  comp.threshold.value = -12;
  comp.knee.value = 4;
  comp.ratio.value = 12;
  comp.attack.value = 0.002;
  comp.release.value = 0.12;
  const out = c.createGain();
  out.gain.value = 0.85;
  bus.connect(hp);
  hp.connect(lp);
  lp.connect(comp);
  comp.connect(out);
  out.connect(c.destination);
  const send = c.createGain();
  send.gain.value = P.wet;
  const conv = c.createConvolver();
  conv.buffer = makeImpulse(c, P.verb, P.verbDecay);
  bus.connect(send);
  send.connect(conv);
  conv.connect(hp);
  const noise = seededNoise(c, 0.03, 4242);
  let nextAt = 0;
  /** Sources this engine has scheduled, so a skip can cut the whoosh and any queued cue. */
  const scheduled: { src: AudioScheduledSourceNode; stopAt: number }[] = [];

  /** Starts a source and remembers it until its stop time, so `cut` can reach it. */
  function start(src: AudioScheduledSourceNode, t: number, stopAt: number) {
    src.start(t);
    src.stop(stopAt);
    scheduled.push({ src, stopAt });
    if (scheduled.length > 64) {
      const now = c.currentTime;
      for (let i = scheduled.length - 1; i >= 0; i--)
        if ((scheduled[i]?.stopAt ?? 0) <= now) scheduled.splice(i, 1);
    }
  }

  function cut(t: number) {
    for (const { src, stopAt } of scheduled.splice(0)) {
      if (stopAt <= t) continue;
      try {
        // Before the start time this cancels the cue; after it, it stops the sound.
        src.stop(t);
      } catch {
        // Already stopped: nothing to cut.
      }
    }
  }

  function voiceOut(pan: number): AudioNode {
    const g = c.createGain();
    // Older Safari has no stereo panner: skip the pan, keep the sound.
    if (typeof c.createStereoPanner === "function") {
      const p = c.createStereoPanner();
      p.pan.value = clamp(pan, -0.85, 0.85);
      g.connect(p);
      p.connect(bus);
    } else {
      g.connect(bus);
    }
    return g;
  }

  function osc(
    dest: AudioNode,
    type: OscillatorType,
    f0: number,
    f1: number,
    t: number,
    dur: number,
    gain: number,
    attack = 0.004,
    vibHz = 0,
    vibDepth = 0,
  ) {
    const o = c.createOscillator();
    const a = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    if (vibHz) {
      const l = c.createOscillator();
      const lg = c.createGain();
      l.frequency.value = vibHz;
      lg.gain.value = vibDepth;
      l.connect(lg);
      lg.connect(o.frequency);
      start(l, t, t + dur + 0.05);
    }
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(a);
    a.connect(dest);
    start(o, t, t + dur + 0.05);
  }

  function click(dest: AudioNode, t: number, gain: number, freq: number) {
    const s = c.createBufferSource();
    const bp = c.createBiquadFilter();
    const a = c.createGain();
    s.buffer = noise;
    bp.type = "bandpass";
    bp.frequency.value = freq;
    bp.Q.value = 0.9;
    a.gain.setValueAtTime(gain, t);
    a.gain.exponentialRampToValueAtTime(0.0001, t + 0.006);
    s.connect(bp);
    bp.connect(a);
    a.connect(dest);
    start(s, t, t + 0.02);
  }

  /** One plucked note in the style's voice. */
  function pluck(
    t: number,
    f: number,
    g: number,
    pan: number,
    decay: number,
    muffled: boolean,
  ) {
    let dest = voiceOut(pan);
    if (muffled) {
      const m = c.createBiquadFilter();
      m.type = "lowpass";
      m.frequency.value = 1100;
      m.connect(dest);
      dest = m;
    }
    if (P.voice === "bell") {
      osc(dest, "sine", f, f, t, decay, g);
      osc(dest, "sine", f * 2.76, f * 2.76, t, decay * 0.35, g * 0.25, 0.003);
      click(dest, t, g * 0.3, 3200);
    } else if (P.voice === "pluck") {
      // Kalimba tine: warm sine body with a quick pitch settle, a short octave partial, a wooden knock.
      const bo = c.createOscillator();
      const ba = c.createGain();
      bo.type = "sine";
      bo.frequency.setValueAtTime(f * 1.012, t);
      bo.frequency.exponentialRampToValueAtTime(f, t + 0.025);
      ba.gain.setValueAtTime(0.0001, t);
      ba.gain.exponentialRampToValueAtTime(g, t + 0.004);
      ba.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      bo.connect(ba);
      ba.connect(dest);
      start(bo, t, t + decay + 0.05);
      osc(dest, "sine", f * 2, f * 2, t, 0.08, g * 0.18, 0.002);
      osc(dest, "sine", f * 3, f * 3, t, 0.035, g * 0.07, 0.002);
      click(dest, t, g * 0.35, 1200);
    } else {
      const l2 = c.createBiquadFilter();
      l2.type = "lowpass";
      l2.frequency.value = 3000;
      l2.connect(dest);
      osc(l2, "square", f, f, t, decay, g * 0.78, 0.002);
      osc(l2, "square", f * 2, f * 2, t, 0.03, g * 0.28, 0.001);
    }
  }

  function play(cue: EnginePlay, t0: number): number {
    let t = t0;
    switch (cue.name) {
      case "neuron": {
        // The queue keeps at least 70 ms between connection notes so a fast run stays distinct.
        t = Math.max(t, nextAt);
        nextAt = t + 0.07;
        const hall = cue.tier === "hall";
        const ladder = hall ? HALL_LADDER : LADDER;
        const st = ladder[Math.min(cue.index, ladder.length - 1)] ?? 0;
        pluck(
          t,
          C5 * 2 ** (st / 12),
          P.note * (hall ? 0.85 : 1),
          cue.pan,
          hall ? P.decay * 0.7 : P.decay,
          hall,
        );
        return t;
      }
      case "chord": {
        const notes = CHORD[cue.tier];
        const g = (P.note * 0.95) / Math.sqrt(notes.length);
        const frontier = cue.tier === "frontier";
        const stag =
          P.voice === "pluck"
            ? frontier
              ? 0.07
              : 0.06
            : frontier
              ? 0.045
              : 0.035;
        const dec = P.decay * CHORD_DECAY[cue.tier];
        notes.forEach((s, k) => {
          pluck(
            t + k * stag,
            C5 * 2 ** (s / 12),
            g,
            (k - (notes.length - 1) / 2) * 0.25,
            dec,
            false,
          );
        });
        return t;
      }
      case "deadend":
        pluck(t, 392, P.note * 0.9, 0, 0.2, true);
        pluck(t + 0.12, 311, P.note * 0.8, 0, 0.26, true);
        return t;
      case "lost":
        [659, 523, 440].forEach((f, k) => {
          pluck(t + k * 0.15, f, P.note * 0.6, 0, P.decay * 1.4, true);
        });
        return t;
      case "whoosh": {
        const dur = Math.max(0.6, cue.duration / 1000);
        const src = c.createBufferSource();
        const bp = c.createBiquadFilter();
        const a = c.createGain();
        src.buffer = seededNoise(c, dur, 99);
        bp.type = "bandpass";
        bp.Q.value = 1.2;
        bp.frequency.setValueAtTime(600, t);
        bp.frequency.exponentialRampToValueAtTime(2400, t + dur * 0.85);
        a.gain.setValueAtTime(0.0001, t);
        a.gain.exponentialRampToValueAtTime(0.03, t + dur * 0.35);
        a.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(bp);
        bp.connect(a);
        a.connect(bus);
        start(src, t, t + dur + 0.05);
        return t;
      }
      case "boing":
      case "voice": {
        const vo = voiceOut(0);
        const vlp = c.createBiquadFilter();
        vlp.type = "lowpass";
        vlp.frequency.value = 2600;
        vlp.connect(vo);
        const gm = cue.gain;
        if (cue.name === "boing") {
          const bo = c.createOscillator();
          const ba = c.createGain();
          bo.type = "sine";
          bo.frequency.setValueAtTime(300, t);
          bo.frequency.exponentialRampToValueAtTime(700, t + 0.06);
          bo.frequency.exponentialRampToValueAtTime(400, t + 0.26);
          ba.gain.setValueAtTime(0.0001, t);
          ba.gain.exponentialRampToValueAtTime(
            0.5 * P.note * gm * 1.05,
            t + 0.015,
          );
          ba.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
          bo.connect(ba);
          ba.connect(vlp);
          start(bo, t, t + 0.32);
          return t;
        }
        const spec = VOICES[cue.voice];
        if (P.voice === "pluck") {
          // Kalimba family: each tone is a plucked tine that glides, with the same knock and octave partial.
          for (const s of spec) {
            const lv = s[3] * P.note * gm * 1.15;
            const ts = t + s[4];
            const dur = Math.max(0.12, s[2] * 1.4);
            osc(vlp, "sine", s[0] * 1.01, s[1], ts, dur, lv, 0.004, s[5], s[6]);
            osc(vlp, "sine", s[0] * 2, s[1] * 2, ts, 0.07, lv * 0.2, 0.002);
            click(vlp, ts, lv * 0.3, 1200);
          }
        } else {
          for (const s of spec) {
            const lv = s[3] * P.note * gm * 1.05;
            osc(vlp, "sine", s[0], s[1], t + s[4], s[2], lv, 0.01, s[5], s[6]);
            osc(
              vlp,
              "sine",
              s[0] * 2,
              s[1] * 2,
              t + s[4],
              s[2] * 0.6,
              lv * 0.25,
              0.01,
            );
          }
        }
        return t;
      }
    }
  }

  return { out, play, cut };
}
