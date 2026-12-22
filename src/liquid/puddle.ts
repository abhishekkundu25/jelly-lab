import type { Thickness } from "./kinds";

/** Half the edge of the square of table that puddles can cover, and the cells across it. */
export const PUDDLE_HALF = 7.5;
export const PUDDLE_CELLS = 240;
const CELL = (2 * PUDDLE_HALF) / PUDDLE_CELLS;
const AREA = CELL * CELL;
/** Seconds of one step. */
const STEP = 1 / 240;
/** The largest part of a difference in depth that may even out in one step. With more, a deep puddle would shake. */
const FASTEST = 0.14;
/** Weights of the four nearest neighbours and of the four beyond the corners, which make it spread evenly to all sides. */
const NEAR = 2 / 3, FAR = 1 / 6;
/** When no more than this goes between any two cells in a step, nobody sees it move any more. */
const STILL = 1.5e-5;
/** How much may go between two cells before the picture of it is out of date. */
const SEEN = 1e-4;
/** Cells around the puddle in which it may spread before the next look. */
const MARGIN = 2;

export interface Area {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

/** What a puddle looked like at some moment. Never changed once made. */
export interface PuddleShot {
  readonly area: Area | null;
  /** The liquids in it, and their depths in the area, one after another. */
  readonly kinds: readonly number[];
  readonly depths: Float32Array;
  readonly bytes: number;
}

const NOTHING: PuddleShot = { area: null, kinds: [], depths: new Float32Array(0), bytes: 0 };

/**
 * Liquid on the table, as its depth in the cells of a grid. It follows the equation of a thin film that sinks under its
 * own weight: what goes from cell to cell grows with the cube of the depth, so a deep puddle runs and a thin one creeps.
 * Below a certain depth it stands. It goes around jelly and never gets more or less.
 */
export class Puddle {
  /** One list of depths for each liquid. */
  readonly depths: Float32Array[];
  /** All cells with liquid lie in it, and all that may get some in the next step. Null when there is none. */
  area: Area | null = null;
  /** Whether it is still on its way. */
  moves = false;
  /** Grows with every change. */
  version = 0;
  private readonly total = new Float32Array(PUDDLE_CELLS ** 2);
  /** 1 where jelly stands. */
  readonly blocked = new Uint8Array(PUDDLE_CELLS ** 2);
  /** The depth at which it stands, a little different everywhere, as on real stone. */
  private readonly grip = new Float32Array(PUDDLE_CELLS ** 2);
  private late = 0;
  /** What has gone between the two cells with the most flow since the last change of `version`. */
  private unseen = 0;
  private shot: PuddleShot = NOTHING;
  private shotVersion = 0;

  constructor(private readonly kinds: readonly Thickness[]) {
    this.depths = kinds.map(() => new Float32Array(PUDDLE_CELLS ** 2));
    for (let i = 0; i < this.grip.length; i++) {
      const x = i % PUDDLE_CELLS, z = Math.floor(i / PUDDLE_CELLS);
      this.grip[i] = 1 + 0.16 * Math.sin(0.31 * x + 1.7 * Math.sin(0.13 * z)) + 0.16 * Math.sin(0.37 * z + 1.9 * Math.sin(0.17 * x) + 2);
    }
  }

  clear(): void {
    for (const list of [...this.depths, this.total]) list.fill(0);
    this.area = null;
    this.moves = false;
    this.version++;
  }

  /** Whether a place is on the grid, less a border that no puddle reaches. */
  reaches(x: number, z: number): boolean {
    return Math.max(Math.abs(x), Math.abs(z)) < PUDDLE_HALF - 0.4;
  }

  depthAt(x: number, z: number): number {
    return this.reaches(x, z) ? this.total[cellAt(x) + PUDDLE_CELLS * cellAt(z)]! : 0;
  }

  /** Adds liquid at a place, spread over the cells around it. */
  add(kind: number, x: number, z: number, volume: number, radius: number): void {
    if (!this.reaches(x, z) || volume <= 0) return;
    const reach = Math.max(CELL, radius), depths = this.depths[kind]!;
    const x0 = cellAt(x - reach), x1 = cellAt(x + reach), z0 = cellAt(z - reach), z1 = cellAt(z + reach);
    const shareOf = (i: number, j: number) => Math.max(0, 1.2 - (((i + 0.5) * CELL - PUDDLE_HALF - x) ** 2 + ((j + 0.5) * CELL - PUDDLE_HALF - z) ** 2) / reach ** 2);
    let sum = 0;
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) sum += shareOf(i, j);
    for (let j = z0; j <= z1; j++)
      for (let i = x0; i <= x1; i++) {
        const depth = (volume * shareOf(i, j)) / sum / AREA, at = i + PUDDLE_CELLS * j;
        depths[at]! += depth;
        this.total[at]! += depth;
      }
    const { area } = this;
    this.area = grown({ x0: Math.min(x0, area?.x0 ?? x0), z0: Math.min(z0, area?.z0 ?? z0), x1: Math.max(x1, area?.x1 ?? x1), z1: Math.max(z1, area?.z1 ?? z1) }, area ? 0 : MARGIN);
    this.moves = true;
    this.version++;
  }

  /** Says where jelly stands, as the vertices of its surface. Call it with every jelly after `unblock`. */
  block(position: Float32Array): void {
    for (let i = 0; i < position.length; i += 3) {
      if (position[i + 1]! > 0.03) continue;
      const x = position[i]!, z = position[i + 2]!;
      if (this.reaches(x, z)) this.blocked[cellAt(x) + PUDDLE_CELLS * cellAt(z)] = 1;
    }
  }

  unblock(): void {
    this.blocked.fill(0);
  }

  update(dt: number): void {
    if (!this.moves || !this.area) return;
    this.late = Math.min(this.late + dt, 6 * STEP);
    let steps = 0, most = 0;
    for (; this.late >= STEP; this.late -= STEP, steps++) most = Math.max(most, this.step());
    if (steps === 0) return;
    this.unseen += steps * most;
    this.moves = most >= STILL;
    if (this.unseen > SEEN || !this.moves) this.version++, (this.unseen = 0);
    this.measure();
  }

  /** Returns the greatest change of depth. */
  private step(): number {
    const { total, blocked, grip, depths, kinds } = this, { x0, z0, x1, z1 } = this.area!;
    const width = PUDDLE_CELLS;
    let most = 0;
    const present = this.kindsIn(this.area!), lists = present.map((kind) => depths[kind]!);
    // The thickest liquid of a mixture has the say.
    const { spread, stand } = kinds[present[0] ?? 0]!;
    for (let j = z0; j < z1; j++)
      for (let i = x0; i < x1; i++) {
        const a = i + width * j;
        const here = total[a]!;
        // To the right, and to the three below.
        for (let k = 0; k < 4; k++) {
          const b = a + (k === 0 ? 1 : width + k - 2);
          if (k === 1 && i === x0) continue;
          const there = total[b]!;
          if (here === there) continue;
          const from = here > there ? a : b, to = here > there ? b : a, deep = total[from]!;
          const loose = deep - stand * grip[from]!;
          if (loose <= 0 || (blocked[to] && !blocked[from])) continue;
          const share = Math.min(FASTEST, spread * loose * loose * deep * (STEP / AREA));
          const flow = share * (k === 0 || k === 2 ? NEAR : FAR) * Math.min(Math.abs(here - there), loose);
          if (flow < 1e-7) continue;
          most = Math.max(most, flow);
          for (const list of lists) {
            const part = (flow * list[from]!) / deep;
            list[from]! -= part;
            list[to]! += part;
          }
        }
      }
    // All flows above were worked out from the depths before the step.
    for (let j = z0; j <= z1; j++)
      for (let a = x0 + width * j; a <= x1 + width * j; a++) {
        let sum = 0;
        for (const list of lists) sum += list[a]!;
        total[a] = sum;
      }
    return most;
  }

  /** The liquids that are in an area, the thickest first. */
  private kindsIn({ x0, z0, x1, z1 }: Area): number[] {
    return [...this.depths.keys()].filter((kind) => {
      const list = this.depths[kind]!;
      for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) if (list[i + PUDDLE_CELLS * j]! > 0) return true;
      return false;
    });
  }

  private measure(): void {
    const { total } = this, { x0, z0, x1, z1 } = this.area!;
    let a = PUDDLE_CELLS, b = PUDDLE_CELLS, c = 0, d = 0;
    for (let j = z0; j <= z1; j++)
      for (let i = x0; i <= x1; i++) {
        if (total[i + PUDDLE_CELLS * j]! < 1e-6) continue;
        a = Math.min(a, i), c = Math.max(c, i), b = Math.min(b, j), d = Math.max(d, j);
      }
    this.area = c < a ? null : grown({ x0: a, z0: b, x1: c, z1: d }, MARGIN);
  }

  /** All liquid on the table. */
  get volume(): number {
    return this.total.reduce((sum, depth) => sum + depth, 0) * AREA;
  }

  save(): PuddleShot {
    if (this.shotVersion === this.version) return this.shot;
    this.shotVersion = this.version;
    const { area } = this;
    if (!area) return (this.shot = NOTHING);
    const wide = area.x1 - area.x0 + 1, high = area.z1 - area.z0 + 1;
    const kinds = this.kindsIn(area), depths = new Float32Array(wide * high * kinds.length);
    kinds.forEach((kind, k) => {
      const list = this.depths[kind]!;
      for (let j = 0; j < high; j++) {
        const from = area.x0 + PUDDLE_CELLS * (area.z0 + j);
        depths.set(list.subarray(from, from + wide), wide * (j + high * k));
      }
    });
    return (this.shot = { area, kinds, depths, bytes: depths.byteLength });
  }

  load(shot: PuddleShot): void {
    if (shot === this.shot && this.shotVersion === this.version) return;
    this.clear();
    const { area, kinds, depths } = shot;
    this.area = area;
    this.shot = shot;
    this.shotVersion = this.version;
    if (!area) return;
    const wide = area.x1 - area.x0 + 1, high = area.z1 - area.z0 + 1;
    kinds.forEach((kind, k) => {
      const list = this.depths[kind]!;
      for (let j = 0; j < high; j++)
        for (let i = 0; i < wide; i++) {
          const at = area.x0 + i + PUDDLE_CELLS * (area.z0 + j), depth = depths[i + wide * (j + high * k)]!;
          list[at] = depth;
          this.total[at]! += depth;
        }
    });
    this.moves = true;
  }
}

const cellAt = (x: number): number => Math.min(PUDDLE_CELLS - 1, Math.max(0, Math.floor((x + PUDDLE_HALF) / CELL)));

function grown({ x0, z0, x1, z1 }: Area, by: number): Area {
  const last = PUDDLE_CELLS - 1;
  return { x0: Math.max(0, x0 - by), z0: Math.max(0, z0 - by), x1: Math.min(last, x1 + by), z1: Math.min(last, z1 + by) };
}
