import { clamp, type Random } from "./dsp";
import {
  impactSound, knifeTapSound, partSound, pokeSound, releaseSound, sliceLoop, smashSound, squishLoop, tearSound,
  wobbleLoop, type Samples,
} from "./sounds";

/** Every call takes the context time at which it should be heard, so that a test can script a scene. */
export interface Synth {
  impact(time: number, speed: number, size: number, pan: number): void;
  poke(time: number, strength: number, pan: number): void;
  release(time: number, stretch: number, pan: number): void;
  tear(time: number, size: number, pan: number): void;
  part(time: number, size: number, pan: number): void;
  smash(time: number, strength: number, pan: number): void;
  knifeTap(time: number, pan: number): void;
  setSquish(time: number, amount: number): void;
  setSlice(time: number, amount: number): void;
  setWobble(time: number, energy: number, size: number): void;
}

/** Nothing here reaches past 6 kHz, so a low rate halves the work. The browser resamples on playback. */
const RATE = 24000;

export interface Loops {
  squish: Samples;
  slice: Samples;
  wobble: Samples;
}

/** Takes tens of milliseconds, so render these before the first touch. */
export const renderLoops = (random: Random = Math.random): Loops => ({
  squish: squishLoop(RATE, random),
  slice: sliceLoop(RATE, random),
  wobble: wobbleLoop(RATE, random),
});

const MAX_VOICES = 12;
const MIN_IMPACT_SPEED = 0.2;

/** Seconds before the same event may sound again. */
const MIN_GAP = { impact: 0.06, poke: 0.07, release: 0.08, tear: 0.12, part: 0.12, smash: 0.15, knifeTap: 0.12 };
type EventName = keyof typeof MIN_GAP;

/** Dry signal with a short, dark tail: a small room with soft furnishings, heard from very close. */
function roomImpulse(ctx: BaseAudioContext, random: Random): AudioBuffer {
  const seconds = 0.32;
  const buffer = ctx.createBuffer(2, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let dull = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / ctx.sampleRate;
      const brightness = 0.32 * Math.exp(-t / 0.08) + 0.04;
      dull += brightness * (random() * 2 - 1 - dull);
      data[i] = dull * Math.min(1, t / 0.004) * Math.exp(-t / 0.055) * (1 - t / seconds);
    }
  }
  return buffer;
}

/** Linear up to 0.7, then bends so that nothing can pass 0.89 (-1 dBFS). */
function ceilingCurve(): Float32Array<ArrayBuffer> {
  const knee = 0.7;
  const room = 0.19;
  return Float32Array.from({ length: 2049 }, (_, i) => {
    const x = i / 1024 - 1;
    const over = Math.abs(x) - knee;
    return over <= 0 ? x : Math.sign(x) * (knee + room * Math.tanh(over / room));
  });
}

export function createSynth(
  ctx: BaseAudioContext,
  destination: AudioNode,
  loops: Loops,
  random: Random = Math.random,
): Synth {
  const bus = ctx.createGain();
  const air = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 5200, Q: 0.5 });
  const limiter = new DynamicsCompressorNode(ctx, { threshold: -10, knee: 8, ratio: 12, attack: 0.002, release: 0.14 });
  const ceiling = new WaveShaperNode(ctx, { curve: ceilingCurve() });
  const room = new ConvolverNode(ctx, { buffer: roomImpulse(ctx, random) });
  const roomSend = new GainNode(ctx, { gain: 0.16 });
  bus.connect(air);
  bus.connect(roomSend).connect(room).connect(air);
  air.connect(limiter).connect(ceiling).connect(destination);

  const voices: { source: AudioBufferSourceNode; gain: GainNode }[] = [];
  const lastHeard = new Map<EventName, { time: number; level: number }>();

  function toBuffer(samples: Samples): AudioBuffer {
    const buffer = ctx.createBuffer(1, samples.length, RATE);
    buffer.copyToChannel(samples, 0);
    return buffer;
  }

  function play(name: EventName, time: number, level: number, pan: number, render: () => Samples) {
    const last = lastHeard.get(name);
    // A clearly louder hit may cut in early, otherwise a soft first touch would hide the real one.
    const gap = last && level > last.level * 1.7 ? 0.02 : MIN_GAP[name];
    if (last && time - last.time < gap) return;
    lastHeard.set(name, { time, level });

    const source = new AudioBufferSourceNode(ctx, { buffer: toBuffer(render()) });
    const gain = new GainNode(ctx, { gain: level });
    const panner = new StereoPannerNode(ctx, { pan: clamp(pan, -1, 1) * 0.6 });
    source.connect(gain).connect(panner).connect(bus);
    source.start(time);

    const voice = { source, gain };
    voices.push(voice);
    source.onended = () => {
      panner.disconnect();
      const index = voices.indexOf(voice);
      if (index >= 0) voices.splice(index, 1);
    };
    if (voices.length > MAX_VOICES) {
      const oldest = voices.shift()!;
      oldest.gain.gain.setTargetAtTime(0, time, 0.012);
      oldest.source.stop(time + 0.08);
    }
  }

  function createLayer(samples: Samples, brightest: number) {
    const source = new AudioBufferSourceNode(ctx, { buffer: toBuffer(samples), loop: true });
    const tone = new BiquadFilterNode(ctx, { type: "lowpass", frequency: brightest, Q: 0.4 });
    const gain = new GainNode(ctx, { gain: 0 });
    source.connect(tone).connect(gain).connect(bus);
    source.start(0, (random() * samples.length) / RATE);
    let silent = true;
    return (time: number, level: number, brightness: number, speed: number) => {
      if (silent && level < 0.0005) return;
      silent = level < 0.0005;
      gain.gain.cancelScheduledValues(time);
      gain.gain.setTargetAtTime(level, time, level > 0 ? 0.03 : 0.07);
      // Falls silent by itself if the page stops sending frames.
      gain.gain.setTargetAtTime(0, time + 0.3, 0.08);
      tone.frequency.setTargetAtTime(brightest * brightness, time, 0.05);
      source.playbackRate.setTargetAtTime(speed, time, 0.08);
    };
  }

  const squish = createLayer(loops.squish, 2400);
  const slice = createLayer(loops.slice, 2000);
  const wobble = createLayer(loops.wobble, 600);

  return {
    impact(time, speed, size, pan) {
      if (!(speed > MIN_IMPACT_SPEED)) return;
      const hardness = clamp(speed / 8, 0, 1);
      const weight = 0.35 + 0.65 * Math.pow(clamp(size, 0, 1), 0.35);
      play("impact", time, 0.62 * Math.pow(hardness, 0.65) * weight, pan, () => impactSound(RATE, random, hardness, size));
    },
    poke(time, strength, pan) {
      const s = clamp(strength, 0, 1);
      play("poke", time, 0.12 + 0.22 * s, pan, () => pokeSound(RATE, random, s));
    },
    release(time, stretch, pan) {
      const s = clamp(stretch, 0, 1);
      play("release", time, 0.16 + 0.26 * s, pan, () => releaseSound(RATE, random, s));
    },
    tear(time, size, pan) {
      play("tear", time, 0.28 + 0.2 * clamp(size, 0, 1), pan, () => tearSound(RATE, random, size));
    },
    part(time, size, pan) {
      play("part", time, 0.16 + 0.14 * clamp(size, 0, 1), pan, () => partSound(RATE, random, size));
    },
    smash(time, strength, pan) {
      const s = clamp(strength, 0, 1);
      play("smash", time, 0.42 + 0.36 * s, pan, () => smashSound(RATE, random, s));
    },
    knifeTap(time, pan) {
      play("knifeTap", time, 0.14, pan, () => knifeTapSound(RATE, random));
    },
    setSquish(time, amount) {
      const a = clamp(amount, 0, 1);
      squish(time, 0.2 * Math.pow(a, 1.3), 0.3 + 0.7 * a, 0.8 + 0.35 * a);
    },
    setSlice(time, amount) {
      const a = clamp(amount, 0, 1);
      slice(time, 0.12 * Math.pow(a, 1.2), 0.45 + 0.55 * a, 0.85 + 0.25 * a);
    },
    setWobble(time, energy, size) {
      const e = clamp(energy, 0, 1);
      wobble(time, 0.05 * Math.pow(e, 1.5), 0.6 + 0.4 * e, clamp(Math.pow(clamp(size, 0.03, 1), -0.2), 1, 1.8));
    },
  };
}
