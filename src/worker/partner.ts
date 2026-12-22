import type { Larder } from "../audio/larder.ts";
import type { BodyShape, BodyState, CutPlane, CutResult, DeformedSurface, ImpactEvent, MouldId } from "../core/types.ts";
import { cutBody, rememberMould } from "../geometry/index.ts";
import { remember } from "../physics/derive.ts";
import type { Foreseen, Movable } from "../physics/index.ts";
import { surfaceIn } from "./helper.ts";
import type { Order, Report, ShapeKey, StepReport } from "./messages.ts";

/** Steps that are ordered before they are needed. More of them would be lost when somebody touches the jelly. */
const AHEAD = 3;
/** After this many steps in a row that came too late, the worker gets a pause of so many steps. */
const MOST_LATE = 4;
const PAUSE = 60;

/** A line to a helper on another thread. */
export interface Line {
  send(order: Order, transfer: ArrayBuffer[]): void;
  onReport: ((report: Report) => void) | null;
}

/** Starts the worker. Returns null where there are none, and then the page does everything itself. */
export function openLine(): Line | null {
  if (typeof Worker === "undefined") return null;
  try {
    const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const line: Line = { send: (order, transfer) => worker.postMessage(order, transfer), onReport: null };
    worker.onmessage = ({ data }: MessageEvent<Report>) => line.onReport?.(data);
    return line;
  } catch {
    return null;
  }
}

/** A cut that somebody expects, of a shape in one position. */
interface Expected {
  readonly job: number;
  readonly position: Float32Array;
  readonly plane: CutPlane;
  answer: { readonly result: CutResult | null } | null;
}

function sameBits(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  const p = new Uint32Array(a.buffer, a.byteOffset, a.length), q = new Uint32Array(b.buffer, b.byteOffset, b.length);
  for (let i = 0; i < p.length; i++) if (p[i] !== q[i]) return false;
  return true;
}

const samePlane = (a: CutPlane, b: CutPlane): boolean =>
  a.roughness === b.roughness && a.seed === b.seed && a.origin.every((v, i) => Object.is(v, b.origin[i])) && a.normal.every((v, i) => Object.is(v, b.normal[i]));

/**
 * The page's side of the worker. It holds results that the page would otherwise work out itself, and hands one out only
 * if it was made from the same bits. So the jelly does not depend on whether the worker is fast, slow or missing.
 */
export class Partner {
  /** What became of steps and cuts: taken from the worker, ordered but not there in time, or never ordered. */
  /** Told about impacts as soon as they are known, with the number of steps until they come. */
  onImpacts: ((impacts: readonly ImpactEvent[], steps: number) => void) | null = null;
  readonly tally = { step: 0, lateStep: 0, ownStep: 0, cut: 0, lateCut: 0, ownCut: 0 };
  private larder: Larder | null = null;
  private readonly keys = new WeakMap<BodyShape, ShapeKey>();
  private readonly gone = new FinalizationRegistry<ShapeKey>((key) => this.send({ kind: "forget", key }));
  private lastKey = 0;

  private readonly cuts = new WeakMap<BodyShape, Expected>();
  private readonly jobs = new Map<number, Expected>();
  private lastJob = 0;

  /** Whether the worker works on what comes next, from the state with this revision on. */
  private running = false;
  private course = 0;
  private revision = -1;
  private lastRevision = -1;
  private readonly steps = new Map<number, StepReport>();
  /** Steps of the course that the page has done, and the numbers of substeps it has ordered beyond them. */
  private done = 0;
  private planned: number[] = [];
  private late = 0;
  private pause = 0;
  /** The step the page has just taken over. */
  private current: StepReport | null = null;
  private readonly used: ArrayBuffer[] = [];
  private readonly world: Movable;
  private readonly line: Line | null;

  constructor(world: Movable, line: Line | null) {
    this.world = world;
    this.line = line;
    if (!line) return;
    line.onReport = (report) => this.receive(report);
    world.foresee = (count) => this.foresee(count);
  }

  /** Whether there is a worker. */
  get helps(): boolean {
    return this.line !== null;
  }

  /** Has the moulds made before anybody picks them. */
  prepareMoulds(moulds: readonly MouldId[]): void {
    for (const mould of moulds) this.send({ kind: "mould", mould });
  }

  /** Makes the sounds for a larder. */
  supply(larder: Larder): void {
    if (!this.line) return;
    this.larder = larder;
    larder.open((recipe, urgent) => this.send({ kind: "sound", recipe, urgent }));
  }

  /** Has a cut worked out that may come soon, if the body has not moved by then. */
  expectCut({ shape, position }: BodyState, plane: CutPlane): void {
    if (!this.line) return;
    const before = this.cuts.get(shape);
    if (before && samePlane(before.plane, plane) && sameBits(before.position, position)) return;
    if (before) this.jobs.delete(before.job);
    const cut: Expected = { job: ++this.lastJob, position: position.slice(), plane, answer: null };
    this.cuts.set(shape, cut);
    this.jobs.set(cut.job, cut);
    this.send({ kind: "cut", job: cut.job, key: this.keyOf(shape), position, plane });
  }

  /** Whether `cut` has the answer already. */
  knowsCut(state: BodyState, plane: CutPlane): boolean {
    return this.expected(state, plane)?.answer != null;
  }

  cut(state: BodyState, plane: CutPlane): CutResult | null {
    const cut = this.expected(state, plane);
    this.tally[cut?.answer ? "cut" : cut ? "lateCut" : "ownCut"]++;
    return cut?.answer ? cut.answer.result : cutBody(state, plane);
  }

  private expected({ shape, position }: BodyState, plane: CutPlane): Expected | undefined {
    const cut = this.cuts.get(shape);
    return cut && samePlane(cut.plane, plane) && sameBits(cut.position, position) ? cut : undefined;
  }

  /** The surface of a body after the latest step, if that came from the worker and the body moves. */
  skinOf({ id, shape }: BodyState): DeformedSurface | null {
    if (!this.current) return null;
    let at = 0;
    for (const other of this.current.moving) {
      if (other === id) return surfaceIn(this.current.skins, at, shape);
      at += 2 * this.world.bodies.get(other)!.shape.surface.rest.byteLength;
    }
    return null;
  }

  /** Runs after each step of `count` substeps and orders the next ones. */
  prepare(count: number): void {
    const { world } = this;
    if (!this.line || count === 0) return;
    if (this.current) this.used.push(this.current.block, this.current.skins);
    this.current = null;
    const settled = world.revision === this.lastRevision;
    this.lastRevision = world.revision;
    this.pause = Math.max(0, this.pause - 1);
    const calm = world.untouched && !world.resting && this.pause === 0;
    if (this.running && (!calm || world.revision !== this.revision)) this.stop();
    if (!calm) return;
    if (this.running) {
      const counts: number[] = [];
      while (this.planned.length + counts.length < AHEAD) counts.push(count);
      this.planned.push(...counts);
      const used = this.used.splice(0);
      this.send({ kind: "more", done: this.done, counts, used }, used);
    } else if (settled) this.follow(Array.from({ length: AHEAD }, () => count));
  }

  private follow(counts: number[]): void {
    const { world } = this;
    this.running = true;
    this.course++;
    this.done = this.late = 0;
    this.planned = [...counts];
    this.revision = world.revision;
    const bodies = [...world.bodies.values()].map(({ id, shape }) => ({ id, key: this.keyOf(shape) }));
    const { firmness, damping, tearStretch } = world.material;
    const moment = world.save(this.used.pop());
    this.send(
      { kind: "follow", course: this.course, bodies, gravity: world.gravity, material: { firmness, damping, tearStretch }, moment, counts },
      [moment.block],
    );
  }

  private stop(): void {
    this.running = false;
    this.planned = [];
    for (const { block, skins } of this.steps.values()) this.used.push(block, skins);
    this.used.splice(4);
    this.steps.clear();
    this.send({ kind: "stop" });
  }

  private foresee(count: number): Foreseen | null {
    const step = this.running && this.world.revision === this.revision ? this.steps.get(this.done) : undefined;
    if (!this.running || this.world.revision !== this.revision || this.planned.shift() !== count) {
      if (this.running) this.stop();
      this.tally.ownStep++;
      return null;
    }
    this.steps.delete(this.done++);
    if (step) {
      this.late = 0;
      this.tally.step++;
      return (this.current = step);
    }
    this.tally.lateStep++;
    if (++this.late > MOST_LATE) {
      this.stop();
      this.pause = PAUSE;
    }
    return null;
  }

  private receive(report: Report): void {
    switch (report.kind) {
      case "step":
        if (this.running && report.course === this.course && report.index >= this.done) {
          this.steps.set(report.index, report);
          if (report.impacts.length > 0) this.onImpacts?.(report.impacts, report.index - this.done + 1);
        } else this.used.push(report.block, report.skins);
        return;
      case "cut": {
        report.result?.pieces.forEach(({ shape }, i) => this.meet(shape, report.keys[i]!));
        report.result?.pieces.forEach(({ shape }, i) => remember(shape, report.derived[i]!));
        const cut = this.jobs.get(report.job);
        this.jobs.delete(report.job);
        if (cut) cut.answer = report;
        return;
      }
      case "mould":
        this.meet(report.shape, report.key);
        remember(report.shape, report.derived);
        rememberMould(report.mould, report.shape);
        return;
      case "sound":
        this.larder?.put(report.recipe, report.samples);
        return;
    }
  }

  private keyOf(shape: BodyShape): ShapeKey {
    const known = this.keys.get(shape);
    if (known !== undefined) return known;
    this.meet(shape, ++this.lastKey);
    this.send({ kind: "shape", key: this.lastKey, shape });
    return this.lastKey;
  }

  private meet(shape: BodyShape, key: ShapeKey): void {
    this.keys.set(shape, key);
    this.gone.register(shape, key);
  }

  private send(order: Order, transfer: ArrayBuffer[] = []): void {
    this.line?.send(order, transfer);
  }
}
