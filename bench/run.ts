// Usage: node bench/run.ts [scenario ...] [--rounds 3]
// Times the solver in src against the frozen reference on the same scripts, and measures how far the jelly differs.
import type { BodyState, Physics } from "../src/core/types.ts";
import { deformSurface } from "../src/geometry/index.ts";
import { createPhysics } from "../src/physics/index.ts";
import { deformSurface as referenceDeform } from "./reference/deform.ts";
import { createPhysics as createReference } from "./reference/physics/index.ts";
import { takeTurn } from "./lock.ts";
import { FRAME, SCENARIOS, type Scenario } from "./scenarios.ts";

const args = process.argv.slice(2);
const flag = args.indexOf("--rounds");
const rounds = flag < 0 ? 3 : Number(args.splice(flag, 2)[1]);

interface Run {
  /** Milliseconds per frame in `step`, and in deforming the surfaces of all moving bodies. */
  readonly step: Float64Array;
  readonly deform: Float64Array;
  /** Node positions of all bodies after each frame. */
  readonly track: Float32Array[][];
  readonly cells: number;
}

function play(scenario: Scenario, create: () => Physics, deform: typeof deformSurface, nudge = 0): Run {
  const physics = create();
  scenario.setUp(physics);
  if (nudge) for (const body of physics.bodies.values()) body.velocity[0] += nudge;
  const step = new Float64Array(scenario.frames), deforming = new Float64Array(scenario.frames);
  const track: Float32Array[][] = [];
  const surfaces = new Map<BodyState, { position: Float32Array; normal: Float32Array }>();
  let cells = 0;
  for (let f = 0; f < scenario.frames; f++) {
    scenario.act?.(physics, f);
    for (const body of physics.bodies.values()) {
      const size = body.shape.surface.rest.length;
      if (!surfaces.has(body)) surfaces.set(body, { position: new Float32Array(size), normal: new Float32Array(size) });
    }
    let start = performance.now();
    physics.step(FRAME);
    step[f] = performance.now() - start;
    start = performance.now();
    cells = 0;
    for (const body of physics.bodies.values()) {
      cells += body.shape.lattice.fill.length;
      if (body.velocity.some((v) => v !== 0)) deform(body.shape, body.position, surfaces.get(body)!);
    }
    deforming[f] = performance.now() - start;
    track.push([...physics.bodies.values()].map((b) => b.position.slice()));
  }
  return { step, deform: deforming, track, cells };
}

/** Root mean square and largest distance between matching nodes, over all frames. */
function compare(a: Run, b: Run) {
  let sum = 0, count = 0, worst = 0, exact = true;
  for (let f = 0; f < a.track.length; f++) {
    if (a.track[f].length !== b.track[f].length) return { rms: Infinity, worst: Infinity, exact: false };
    a.track[f].forEach((p, i) => {
      const q = b.track[f][i];
      for (let o = 0; o < p.length; o += 3) {
        const square = (p[o] - q[o]) ** 2 + (p[o + 1] - q[o + 1]) ** 2 + (p[o + 2] - q[o + 2]) ** 2;
        if (square !== 0) exact = false;
        sum += square;
        count++;
        worst = Math.max(worst, square);
      }
    });
  }
  return { rms: Math.sqrt(sum / count), worst: Math.sqrt(worst), exact };
}

const total = (a: Float64Array) => a.reduce((s, x) => s + x, 0);
const quantile = (a: Float64Array, q: number) => a.slice().sort()[Math.min(a.length - 1, Math.floor(q * a.length))];
/** The fastest of all rounds for each frame, which leaves out whatever else the machine was doing. */
const fastest = (runs: Float64Array[]) => runs[0].map((_, f) => Math.min(...runs.map((r) => r[f])));

await takeTurn();
const rows: Record<string, Record<string, string | number>> = {};
for (const scenario of SCENARIOS.filter((s) => args.length === 0 || args.includes(s.name))) {
  play(scenario, createReference, referenceDeform);
  play(scenario, createPhysics, deformSurface);
  const old: Run[] = [], now: Run[] = [];
  for (let r = 0; r < rounds; r++) {
    old.push(play(scenario, createReference, referenceDeform));
    now.push(play(scenario, createPhysics, deformSurface));
  }
  const a = fastest(old.map((r) => r.step)), b = fastest(now.map((r) => r.step));
  const c = fastest(old.map((r) => r.deform)), d = fastest(now.map((r) => r.deform));
  const error = compare(old[0], now[0]);
  // How far the reference strays from itself when its start is changed by less than anyone could see.
  const floor = compare(old[0], play(scenario, createReference, referenceDeform, 1e-4));
  rows[scenario.name] = {
    cells: old[0].cells,
    "ref step ms": +(total(a) / a.length).toFixed(3), "ref p95": +quantile(a, 0.95).toFixed(3),
    "step ms": +(total(b) / b.length).toFixed(3), "p95": +quantile(b, 0.95).toFixed(3),
    "ref deform": +(total(c) / c.length).toFixed(3), "deform": +(total(d) / d.length).toFixed(3),
    speedup: +((total(a) + total(c)) / (total(b) + total(d))).toFixed(2),
    "rms err": error.exact ? "bit-exact" : error.rms.toExponential(1), "max err": error.worst.toExponential(1),
    "floor rms": floor.rms.toExponential(1), "floor max": floor.worst.toExponential(1),
  };
}
console.table(rows);
