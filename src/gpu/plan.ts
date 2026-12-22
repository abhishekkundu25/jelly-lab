import type { BodyShape } from "../core/types.ts";
import { Body } from "../physics/body.ts";
import type { Stiffness } from "../physics/material.ts";
import { cornerWeights } from "../physics/pool.ts";
import { schedule, type Job, type Schedule } from "./schedule.ts";

export const SUBSTEP = 1 / 720;
/**
 * A workgroup steps one jelly with a team of threads for its cells and one for its contacts and gravity. A team is
 * as wide as a subgroup on Apple GPUs, so that each runs its own instructions.
 */
export const CELL_LANES = 32, CONTACT_LANES = 32, STARTS = 2;
/** Words per entry of the tables below. The shader reads them in this layout. */
export const CELL_WORDS = 20, GROUP_WORDS = 16, CONTACT_WORDS = 8, SKIN_WORDS = 8;

/** An entry in use holds this bit, and above it the periods until its first turn. */
export const USED = 0x8000, STAGE_SHIFT = 16;
/** The entry of a group holds its first contact point and from this bit on their number, which is 0 if not in use. */
export const COUNT_SHIFT = 12;
/** Most contact points in a group. */
export const MOST_POINTS = 4;

const EMPTY_DRAG = 0.01;

/** Everything about a kind of jelly that all of its copies share. */
export interface Plan {
  readonly body: Body;
  /** One job per cell, in the order of the cells, and then one per group. */
  readonly jobs: readonly Job[];
  readonly groups: readonly Group[];
  readonly schedule: Schedule;
  /** Contact points that the table is tested against, in the order in which the shader stores them. */
  readonly contacts: Uint32Array;
  /** Positions are stored in units of four cells, in which the deformation gradient is a plain sum of corners. */
  readonly scale: number;
  /** Place of each job in its table: its tick within the period, times the threads for its kind, plus its thread. */
  readonly slot: Uint32Array;
}

/** Contact points in one cell that follow each other in the order of the reference. */
interface Group {
  readonly cell: number;
  readonly sparse: boolean;
  readonly first: number;
  count: number;
}

/** `footHeight` leaves out contact points that lie higher at rest, for shapes that never fall over. */
export function createPlan(shape: BodyShape, footHeight = Infinity): Plan {
  const body = new Body(0, shape);
  const { cells, cellSize } = shape.lattice;
  const groups: Group[] = [];
  const contacts: number[] = [];
  body.contacts.forEach((vertex, i) => {
    if (shape.surface.rest[3 * vertex + 1] >= footHeight) return;
    const cell = shape.embedding.cell[vertex], sparse = i < body.sparseContacts;
    const group = groups.at(-1);
    if (group && group.cell === cell && group.sparse === sparse && group.count < MOST_POINTS) group.count++;
    else groups.push({ cell, sparse, first: contacts.length, count: 1 });
    contacts.push(i);
  });

  if (contacts.length >= 1 << COUNT_SHIFT) throw new Error("Too many contact points");

  const nodesOf = (cell: number) => cells.subarray(8 * cell, 8 * cell + 8);
  const jobs = [
    ...Array.from({ length: body.cellCount }, (_, cell) => ({ nodes: nodesOf(cell), isContact: false })),
    ...groups.map(({ cell }) => ({ nodes: nodesOf(cell), isContact: true })),
  ];
  const plan = schedule(jobs, body.nodeCount, CELL_LANES, CONTACT_LANES, STARTS * CONTACT_LANES);
  const slot = plan.tick.map((tick, job) => (tick % plan.period) * (jobs[job].isContact ? CONTACT_LANES : CELL_LANES) + plan.lane[job]);
  return { body, jobs, groups, schedule: plan, contacts: Uint32Array.from(contacts), scale: 1 / (4 * cellSize), slot };
}

/** What each thread of the first team does at each tick. Holds the material, so it changes with that. */
export function cellTable(
  { body, jobs, schedule: { period, tick }, scale, slot }: Plan, { shear, bulk, viscosity, slow }: Stiffness,
): ArrayBuffer {
  const out = new ArrayBuffer(4 * CELL_WORDS * period * CELL_LANES);
  const u = new Uint32Array(out), f = new Float32Array(out);
  for (let cell = 0; cell < body.cellCount; cell++) {
    const at = CELL_WORDS * slot[cell];
    const { nodes } = jobs[cell];
    u[at] = USED | (Math.floor(tick[cell] / period) << STAGE_SHIFT);
    const w = Array.from(nodes, (node) => 1 / body.nodeMass[node]);
    for (let k = 0; k < 8; k++) f[at + 8 + (k >> 1) + 4 * (k & 1)] = w[k];
    for (let k = 0; k < 4; k++) u[at + 4 + k] = nodes[2 * k] | (nodes[2 * k + 1] << 16);

    // The constants of the implicit step of `solveCells`, with lengths in units of four cells.
    const load = SUBSTEP ** 2 * body.cellVolume[cell] * scale ** 2;
    const viscous = (2 * viscosity) / SUBSTEP + ((2 * shear) / SUBSTEP) * EMPTY_DRAG * (1 - Math.min(1, body.shape.lattice.fill[cell])) ** 4;
    const mobility = Math.max(w.reduce((a, b) => a + b), 4.5 * Math.max(...w));
    const den = 1 + load * mobility * (2 * shear + viscous + 2 * slow);
    f[at + 1] = viscous;
    f[at + 2] = -load / den;
    f[at + 3] = (load * mobility * bulk) / den;
    f[at + 16] = 4 * load;
    f[at + 17] = 4 * load * mobility * (shear + viscous);
  }
  return out;
}

/** What each thread of the second team does at each tick: a group of contact points, and the start of nodes. */
export function groupTable({ jobs, groups, body, schedule: { period, tick, startTick, startLane }, slot }: Plan): Uint32Array<ArrayBuffer> {
  const out = new Uint32Array(GROUP_WORDS * period * CONTACT_LANES);
  groups.forEach(({ first, count }, g) => {
    const job = body.cellCount + g;
    const { nodes } = jobs[job];
    const at = GROUP_WORDS * slot[job];
    out[at] = first | (count << COUNT_SHIFT) | (Math.floor(tick[job] / period) << STAGE_SHIFT);
    for (let k = 0; k < 4; k++) out[at + 4 + k] = nodes[2 * k] | (nodes[2 * k + 1] << 16);
    new Float32Array(out.buffer).set(Array.from(nodes, (node) => 1 / body.nodeMass[node]), at + 8);
  });
  startTick.forEach((t, node) => {
    const lane = startLane[node];
    const at = GROUP_WORDS * ((t % period) * CONTACT_LANES + (lane % CONTACT_LANES)) + 1 + Math.floor(lane / CONTACT_LANES);
    out[at] = node | USED | (Math.floor(t / period) << STAGE_SHIFT);
  });
  return out;
}

/** For each contact point: its place in its cell, its height at rest, the inverse of its mobility, and its area with and without that. */
export function contactTable({ body, contacts, scale }: Plan): Float32Array<ArrayBuffer> {
  const { lattice, embedding } = body.shape;
  const out = new Float32Array(CONTACT_WORDS * Math.max(1, contacts.length));
  const weight = new Float64Array(8);
  contacts.forEach((contact, i) => {
    const at = CONTACT_WORDS * i;
    const vertex = body.contacts[contact];
    const nodes = lattice.cells.subarray(8 * embedding.cell[vertex], 8 * embedding.cell[vertex] + 8);
    cornerWeights(embedding.uvw, 3 * vertex, weight, 0);
    let mobility = 0, height = 0;
    nodes.forEach((node, k) => {
      mobility += weight[k] ** 2 / body.nodeMass[node];
      height += weight[k] * lattice.nodeRest[3 * node + 1];
    });
    for (let k = 0; k < 3; k++) out[at + k] = embedding.uvw[3 * vertex + k];
    out[at + 3] = height * scale;
    out[at + 4] = 1 / mobility;
    out[at + 5] = body.contactArea[contact] * mobility;
    out[at + 6] = body.contactArea[contact];
  });
  return out;
}

/** For each contact point of the whole skin: its nodes and its place in their cell. */
export function skinTable({ body }: Plan): ArrayBuffer {
  const { lattice, embedding } = body.shape;
  const out = new ArrayBuffer(4 * SKIN_WORDS * body.contacts.length);
  const u = new Uint32Array(out), f = new Float32Array(out);
  body.contacts.forEach((vertex, i) => {
    const c = 8 * embedding.cell[vertex];
    for (let k = 0; k < 4; k++) u[SKIN_WORDS * i + k] = lattice.cells[c + 2 * k] | (lattice.cells[c + 2 * k + 1] << 16);
    for (let k = 0; k < 3; k++) f[SKIN_WORDS * i + 4 + k] = embedding.uvw[3 * vertex + k];
  });
  return out;
}

/** Each node at rest. */
export function restTable({ body, scale }: Plan): Float32Array<ArrayBuffer> {
  const { nodeRest } = body.shape.lattice;
  return Float32Array.from({ length: 4 * body.nodeCount }, (_, i) => (i % 4 < 3 ? scale * nodeRest[3 * (i >> 2) + (i % 4)] : 0));
}
