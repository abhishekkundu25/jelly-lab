import type { Random } from "./dsp";
import {
  gravitySound, gulpSound, impactSound, knifeTapSound, partSound, plopSound, pokeSound, releaseSound, resumeSound, smashSound,
  tearSound, tickSound, type Samples,
} from "./sounds";

/** Nothing here reaches past 6 kHz, so a low rate halves the work. The browser resamples on playback. */
export const RATE = 24000;

export type EventName = "impact" | "poke" | "release" | "tear" | "part" | "smash" | "knifeTap" | "resume" | "gulp" | "plop" | "gravity" | "tick";

/** Everything but chance that a sound depends on. */
export interface Recipe {
  readonly name: EventName;
  /** Strength of a touch, size of the piece, or 1 when gravity goes. */
  readonly amount: number;
  /** Of the piece in an impact. */
  readonly size: number;
}

export function makeSound({ name, amount, size }: Recipe, random: Random): Samples {
  switch (name) {
    case "impact": return impactSound(RATE, random, amount, size);
    case "poke": return pokeSound(RATE, random, amount);
    case "release": return releaseSound(RATE, random, amount);
    case "tear": return tearSound(RATE, random, amount);
    case "part": return partSound(RATE, random, amount);
    case "smash": return smashSound(RATE, random, amount);
    case "knifeTap": return knifeTapSound(RATE, random);
    case "resume": return resumeSound(RATE, random);
    case "gulp": return gulpSound(RATE, random, amount);
    case "plop": return plopSound(RATE, random);
    case "gravity": return gravitySound(RATE, random, amount > 0);
    case "tick": return tickSound(RATE, random);
  }
}

/** Sounds that can come at any time and always follow the same recipe. */
const ALWAYS: readonly Recipe[] = ([
  ["smash", 1], ["smash", 0.4], ["poke", 0.35], ["poke", 0.7], ["release", 0.25], ["knifeTap", 0], ["resume", 0],
  ["gravity", 1], ["gravity", 0], ["plop", 0], ["tick", 0],
] as const).map(([name, amount]) => ({ name, amount, size: 0 }));
/** Other sounds that are kept at most. */
const MOST_OTHERS = 8;

const keyOf = ({ name, amount, size }: Recipe) => `${name} ${amount} ${size}`;
const always = new Set(ALWAYS.map(keyOf));

/** Asks somebody else to make a sound. What is urgent will be heard within a few frames. */
export type OrderSound = (recipe: Recipe, urgent: boolean) => void;

/** Sounds made before they are heard. Each is given out once, so that no two are alike. */
export class Larder {
  /** Null stands for a sound that is ordered but not here yet. */
  private readonly shelf = new Map<string, Samples | null>();
  private order: OrderSound | null = null;

  /** From now on sounds are made by somebody else, who hands them in with `put`. */
  open(order: OrderSound): void {
    this.order = order;
    for (const recipe of ALWAYS) this.expect(recipe, false);
  }

  expect(recipe: Recipe, urgent = true): void {
    const key = keyOf(recipe);
    if (!this.order || this.shelf.has(key)) return;
    const others = [...this.shelf.keys()].filter((other) => !always.has(other));
    if (others.length >= MOST_OTHERS) this.shelf.delete(others[0]!);
    this.shelf.set(key, null);
    this.order(recipe, urgent);
  }

  put(recipe: Recipe, samples: Samples): void {
    if (this.shelf.has(keyOf(recipe))) this.shelf.set(keyOf(recipe), samples);
  }

  /** Returns null when there is no such sound, and then it must be made on the spot. */
  take(recipe: Recipe): Samples | null {
    const key = keyOf(recipe);
    const samples = this.shelf.get(key) ?? null;
    if (!samples) return null;
    this.shelf.delete(key);
    if (always.has(key)) this.expect(recipe, false);
    return samples;
  }

  get bytes(): number {
    return [...this.shelf.values()].reduce((sum, samples) => sum + (samples?.byteLength ?? 0), 0);
  }
}
