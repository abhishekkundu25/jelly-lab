import type { ImpactEvent, ToolCollider } from "../core/types.ts";
import { Against, type Body } from "./body.ts";
import { cornerWeights, type Pool } from "./pool.ts";
import { pointInCell } from "./surface.ts";

const TABLE_STATIC = 0.7, TABLE_KINETIC = 0.35;
/** Share of the friction that is left while the foot is slick. */
const SLICK = 0.05;
const JELLY_STATIC = 0.4, JELLY_KINETIC = 0.25;
const TOOL_STATIC = 0.35, TOOL_KINETIC = 0.25;

/** Fastest speed at which an existing overlap is undone, so that deep overlaps do not launch anything. */
const TABLE_RECOVERY = 6, JELLY_RECOVERY = 1.5, TOOL_RECOVERY = 12;

/** Share of an overlap between two bodies that is undone per substep. Less than all of it keeps piles calm. */
const JELLY_GIVE = 0.2;

/** Search radius for body against body. A hash cell is twice as wide, so eight cells cover it. */
const REACH = 0.1;
const HASH_CELL = 2 * REACH;
/** While everything is slower than this, contacts between bodies are searched again only at this interval. */
const CALM_SPEED = 0.6;
const CALM_INTERVAL = 0.045;
const HASH_SIZE = 1 << 14;
/** Two squared distances closer than this belong to the same closest point. */
const SAME_POINT = 1e-9;
/** Most mesh edges walked from the nearest contact point to the nearest vertex. */
const MAX_WALK = 12;

/** Height up to which a point still sticks to the table. */
const TOUCHING = 1e-3;
const LOAD_BLEND = 0.15;

/**
 * The wet film under resting jelly holds it like a suction cup. Its base rises only as fast as air
 * can creep in, so a slow pull peels it off from the edge while a fast one finds it stuck.
 * Force per area and speed.
 */
const SUCTION = 4000;
/** Largest pull that the film bears, and the largest push sideways, in force per area. */
const SUCTION_LIMIT = 1500;
const TACK = 700;
/** The film breaks at this height. Lifted a little, it fails within PEEL_TIME, and sliding wears it off within SLIP. */
const FILM = 0.05;
const PEEL_TIME = 0.4;
const SLIP = 0.25;
/** Seconds of rest until a film has formed. */
const FILM_TIME = 0.8;

const IMPACT_SPEED = 1.2;
const IMPACT_INTERVAL = 0.15;
const TOUCH_MEMORY = 0.1;
const AGAINST_NAMES = ["table", "jelly", "tool"] as const;

export class Contacts {
  readonly impacts: ImpactEvent[] = [];

  /** Pool contact ids that may reach the table during the current span. */
  private table = new Uint32Array(1024);
  private tableBody: Body[] = [];
  private tableCount = 0;

  private pairCells = new Uint32Array(2 * 1024);
  private pairWeights = new Float64Array(16 * 1024);
  private pairNormal = new Float64Array(3 * 1024);
  private pairA: Body[] = [];
  private pairB: Body[] = [];
  private pairContact = new Uint32Array(1024);
  /** Offset between the two points at which they stick together. */
  private pairAnchor = new Float64Array(3 * 1024);
  /**
   * Closing speed that is still to be stopped. It bounds the push, so that a point squeezed
   * between two bodies is not thrown back and forth by its two contacts.
   */
  private pairSpeed = new Float64Array(1024);
  private pairCount = 0;
  /** Seconds since bodies were last tested against each other. */
  private pairAge = Infinity;

  private toolContact = new Uint32Array(1024);
  /** Slab face as axis * 2 + (outward sign is positive ? 1 : 0). */
  private toolFace = new Uint8Array(1024);
  private toolOf: ToolCollider[] = [];
  private toolBody: Body[] = [];
  private toolCount = 0;

  private readonly hashHead = new Int32Array(HASH_SIZE);
  private hashNext = new Int32Array(4096);
  private hashVertex = new Uint32Array(4096);
  private hashOwner = new Uint32Array(4096);
  private hashSpot = new Float64Array(3 * 4096);
  /** For each body, the others whose bounds come close. */
  private readonly near = new Map<Body, Body[]>();
  private stamp = 0;
  private readonly triangle = new Float64Array(4);
  private readonly face = new Float64Array(3);

  /** Position, previous position and inverse mass of the point last evaluated by `evaluate`. */
  private readonly a = new Float64Array(7);
  private readonly b = new Float64Array(7);

  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  /** Forgets all contacts. Must run after any change of the pool layout. */
  clear(): void {
    this.clearSingles();
    this.pairCount = this.pairA.length = this.pairB.length = 0;
    this.pairAge = Infinity;
  }

  private clearSingles(): void {
    this.tableCount = this.toolCount = 0;
    this.tableBody.length = this.toolBody.length = this.toolOf.length = 0;
  }

  /**
   * Finds everything that may touch within the next `span` seconds. `ahead` is the time from now
   * until the tools reach the pose the app gave them.
   */
  detect(bodies: readonly Body[], tools: readonly ToolCollider[], span: number, ahead: number): void {
    this.clearSingles();
    this.stamp++;
    for (const body of bodies) {
      if (!body.asleep) this.detectTable(body, span);
      for (const tool of tools) this.detectTool(body, tool, span, ahead);
    }
    let fastest = 0;
    for (const body of bodies) fastest = Math.max(fastest, body.topSpeed);
    this.pairAge += span;
    if (fastest < CALM_SPEED && this.pairAge < CALM_INTERVAL) return;
    this.pairAge = 0;
    this.pairCount = this.pairA.length = this.pairB.length = 0;
    this.detectPairs(bodies, span);
  }

  /** `ahead` as in `detect`, at the end of the substep. */
  solve(dt: number, ahead: number): void {
    this.solvePairs(dt);
    this.solveTools(dt, ahead);
    this.solveTable(dt);
  }

  private detectTable(body: Body, span: number): void {
    const margin = FILM + 1.5 * body.topSpeed * span;
    if (body.low[1] > margin) return;
    const { contactPoint } = this.pool;
    const end = body.firstContact + body.contacts.length;
    this.table = ensure(this.table, this.tableCount + body.contacts.length);
    for (let i = body.firstContact; i < end; i++) {
      if (contactPoint[i * 3 + 1] > margin) continue;
      this.table[this.tableCount] = i;
      this.tableBody[this.tableCount++] = body;
    }
  }

  private solveTable(dt: number): void {
    const { x, prev, invMass, cells, contactCell, contactWeight, contactPoint, contactArea, tableLoad, tableAnchor, tableGrip } = this.pool;
    for (let i = 0; i < this.tableCount; i++) {
      const id = this.table[i];
      const c = contactCell[id] * 8;
      const o = id * 8;
      let y = 0;
      for (let k = 0; k < 8; k++) y += contactWeight[o + k] * x[cells[c + k] * 3 + 1];
      if (y > (tableGrip[id] > 0 ? FILM : TOUCHING)) {
        tableGrip[id] = 0;
        tableLoad[id] = 0;
        tableAnchor[2 * id] = NaN;
        continue;
      }
      let px = 0, pz = 0, qx = 0, qy = 0, qz = 0, w = 0;
      for (let k = 0; k < 8; k++) {
        const b = contactWeight[o + k];
        const n = cells[c + k];
        px += b * x[n * 3];
        pz += b * x[n * 3 + 2];
        qx += b * prev[n * 3];
        qy += b * prev[n * 3 + 1];
        qz += b * prev[n * 3 + 2];
        w += b * b * invMass[n];
      }
      let depth = Math.max(0, Math.min(-y, Math.max(0, qy - y) + TABLE_RECOVERY * dt));
      if (y <= TOUCHING) tableGrip[id] = this.tableBody[i].welded ? tableGrip[id] : Math.min(1, tableGrip[id] + dt / FILM_TIME);
      else tableGrip[id] = Math.max(0, tableGrip[id] - dt / PEEL_TIME);
      const rise = y - Math.max(0, qy);
      if (rise > 0) {
        const hold = SUCTION * tableGrip[id] * (1 - Math.max(0, y) / FILM) ** 2 * contactArea[id] * w * dt;
        depth = -Math.min((rise * hold) / (1 + hold), SUCTION_LIMIT * contactArea[id] * w * dt * dt);
      }
      tableLoad[id] += (Math.abs(depth) - tableLoad[id]) * LOAD_BLEND;
      if (Number.isNaN(tableAnchor[2 * id])) {
        tableAnchor[2 * id] = qx;
        tableAnchor[2 * id + 1] = qz;
      }
      const sx = px - tableAnchor[2 * id], sz = pz - tableAnchor[2 * id + 1];
      const slide = Math.sqrt(sx * sx + sz * sz);
      const wet = this.tableBody[i].slick > 0 ? SLICK : 1;
      const tack = TACK * tableGrip[id] * contactArea[id] * w * dt * dt;
      const hold = slide <= tack ? 1 : friction(slide, tableLoad[id] + tack / TABLE_KINETIC, wet * TABLE_STATIC, wet * TABLE_KINETIC);
      if (hold < 1) {
        tableGrip[id] = Math.max(0, tableGrip[id] - (slide * (1 - hold)) / SLIP);
        tableAnchor[2 * id] = px - sx * hold;
        tableAnchor[2 * id + 1] = pz - sz * hold;
      }
      this.apply(contactCell[id], contactWeight, o, (-sx * hold) / w, depth / w, (-sz * hold) / w);
      const body = this.tableBody[i];
      if (body.sinceTouch[Against.Table] > 0) {
        this.record(body, Against.Table, (qy - y) / dt, contactPoint[id * 3], 0, contactPoint[id * 3 + 2]);
      }
    }
  }

  private detectTool(body: Body, tool: ToolCollider, span: number, ahead: number): void {
    const { center, velocity } = tool;
    if (!finite(center) || !finite(velocity)) return;
    const slack = 0.03 + Math.min(0.3, 1.5 * body.topSpeed * span);
    const speed = Math.hypot(velocity[0], velocity[1], velocity[2]);
    const reach = (tool.type === "sphere" ? tool.radius : Math.hypot(...tool.halfExtents)) + slack + speed * ahead;
    for (let k = 0; k < 3; k++) {
      if (center[k] + reach < body.low[k] || center[k] - reach > body.high[k]) return;
    }
    const p = this.pool.contactPoint;
    const first = this.toolCount;
    const last = body.firstContact + body.contacts.length;
    this.toolContact = ensure(this.toolContact, first + body.contacts.length);
    this.toolFace = ensure(this.toolFace, first + body.contacts.length);
    const add = (id: number, face: number) => {
      this.toolContact[this.toolCount] = id;
      this.toolFace[this.toolCount] = face;
      this.toolOf[this.toolCount] = tool;
      this.toolBody[this.toolCount++] = body;
    };
    const sx = center[0] - velocity[0] * ahead, sy = center[1] - velocity[1] * ahead, sz = center[2] - velocity[2] * ahead;
    const dx = velocity[0] * span, dy = velocity[1] * span, dz = velocity[2] * span;
    if (tool.type === "sphere") {
      const limit = (tool.radius + slack) ** 2;
      const along = dx * dx + dy * dy + dz * dz;
      for (let v = body.firstContact; v < last; v++) {
        const x = p[v * 3] - sx, y = p[v * 3 + 1] - sy, z = p[v * 3 + 2] - sz;
        const t = along > 0 ? Math.min(1, Math.max(0, (x * dx + y * dy + z * dz) / along)) : 0;
        if ((x - t * dx) ** 2 + (y - t * dy) ** 2 + (z - t * dz) ** 2 < limit) add(v, 0);
      }
    } else {
      const { axisX: a, axisY: b, axisZ: c, halfExtents: e } = tool;
      const da = dx * a[0] + dy * a[1] + dz * a[2], db = dx * b[0] + dy * b[1] + dz * b[2], dc = dx * c[0] + dy * c[1] + dz * c[2];
      for (let v = body.firstContact; v < last; v++) {
        const x = p[v * 3] - sx, y = p[v * 3 + 1] - sy, z = p[v * 3 + 2] - sz;
        const la = x * a[0] + y * a[1] + z * a[2], lb = x * b[0] + y * b[1] + z * b[2], lc = x * c[0] + y * c[1] + z * c[2];
        if (outside(la, da, e[0] + slack) || outside(lb, db, e[1] + slack) || outside(lc, dc, e[2] + slack)) continue;
        const oa = Math.abs(la) - e[0], ob = Math.abs(lb) - e[1], oc = Math.abs(lc) - e[2];
        const face = oa >= ob && oa >= oc ? (la > 0 ? 1 : 0) : ob >= oc ? (lb > 0 ? 3 : 2) : lc > 0 ? 5 : 4;
        add(v, face);
      }
    }
    if (this.toolCount > first && body.asleep) body.wake();
  }

  private solveTools(dt: number, ahead: number): void {
    const { a } = this;
    const { contactCell, contactWeight } = this.pool;
    for (let i = 0; i < this.toolCount; i++) {
      const id = this.toolContact[i];
      const tool = this.toolOf[i];
      const { center, velocity } = tool;
      this.evaluate(contactCell[id], contactWeight, id * 8, a);
      const x = a[0] - center[0] + velocity[0] * ahead;
      const y = a[1] - center[1] + velocity[1] * ahead;
      const z = a[2] - center[2] + velocity[2] * ahead;
      let nx: number, ny: number, nz: number, depth: number;
      if (tool.type === "sphere") {
        const distance = Math.sqrt(x * x + y * y + z * z);
        if (distance >= tool.radius || distance < 1e-6) continue;
        nx = x / distance;
        ny = y / distance;
        nz = z / distance;
        depth = tool.radius - distance;
      } else {
        const axis = this.toolFace[i] >> 1;
        const sign = this.toolFace[i] & 1 ? 1 : -1;
        const e = tool.halfExtents;
        const la = x * tool.axisX[0] + y * tool.axisX[1] + z * tool.axisX[2];
        const lb = x * tool.axisY[0] + y * tool.axisY[1] + z * tool.axisY[2];
        const lc = x * tool.axisZ[0] + y * tool.axisZ[1] + z * tool.axisZ[2];
        if ((axis !== 0 && Math.abs(la) > e[0]) || (axis !== 1 && Math.abs(lb) > e[1]) || (axis !== 2 && Math.abs(lc) > e[2])) continue;
        depth = e[axis] - sign * (axis === 0 ? la : axis === 1 ? lb : lc);
        if (depth <= 0) continue;
        const direction = axis === 0 ? tool.axisX : axis === 1 ? tool.axisY : tool.axisZ;
        nx = direction[0] * sign;
        ny = direction[1] * sign;
        nz = direction[2] * sign;
      }
      let mx = a[0] - a[3] - velocity[0] * dt, my = a[1] - a[4] - velocity[1] * dt, mz = a[2] - a[5] - velocity[2] * dt;
      const normal = mx * nx + my * ny + mz * nz;
      depth = Math.min(depth, Math.max(0, -normal) + TOOL_RECOVERY * dt);
      mx -= normal * nx;
      my -= normal * ny;
      mz -= normal * nz;
      const slip = friction(Math.sqrt(mx * mx + my * my + mz * mz), depth, TOOL_STATIC, TOOL_KINETIC);
      const w = a[6];
      this.apply(
        contactCell[id], contactWeight, id * 8,
        (nx * depth - mx * slip) / w, (ny * depth - my * slip) / w, (nz * depth - mz * slip) / w,
      );
      this.record(this.toolBody[i], Against.Tool, -normal / dt, a[0], a[1], a[2]);
    }
  }

  private detectPairs(bodies: readonly Body[], span: number): void {
    const { near, pool } = this;
    near.clear();
    for (const a of bodies) {
      for (const b of bodies) {
        if (a.id >= b.id || (a.asleep && b.asleep) || !boxesMeet(a, b, REACH)) continue;
        near.set(a, [...(near.get(a) ?? []), b]);
        near.set(b, [...(near.get(b) ?? []), a]);
      }
    }
    if (near.size === 0) return;

    this.hashHead.fill(-1);
    let entries = 0;
    for (const [body, others] of near) {
      const { contactPoint: p } = pool;
      const total = entries + body.sparseContacts;
      this.hashNext = ensure(this.hashNext, total);
      this.hashVertex = ensure(this.hashVertex, total);
      this.hashOwner = ensure(this.hashOwner, total);
      this.hashSpot = ensure(this.hashSpot, 3 * total);
      for (let i = 0; i < body.sparseContacts; i++) {
        const v = 3 * (body.firstContact + i);
        if (!others.some((other) => inBox(other, p[v], p[v + 1], p[v + 2]))) continue;
        const key = hash(Math.floor(p[v] / HASH_CELL), Math.floor(p[v + 1] / HASH_CELL), Math.floor(p[v + 2] / HASH_CELL), body.id);
        for (let k = 0; k < 3; k++) this.hashSpot[3 * entries + k] = p[v + k];
        this.hashNext[entries] = this.hashHead[key];
        this.hashVertex[entries] = body.contacts[i];
        this.hashOwner[entries] = body.id;
        this.hashHead[key] = entries++;
      }
    }
    for (const [body, others] of near) {
      const end = body.firstContact + body.sparseContacts;
      for (let i = body.firstContact; i < end; i++) {
        const o = i * 3;
        const x = pool.contactPoint[o], y = pool.contactPoint[o + 1], z = pool.contactPoint[o + 2];
        for (const other of others) {
          if ((body.asleep && other.asleep) || !inBox(other, x, y, z)) continue;
          const near = this.searchNearest(other, x, y, z);
          if (near >= 0) this.addPair(body, other, near, i, x, y, z, span);
        }
      }
    }
  }

  /** The nearest sparse contact vertex of `other`, or -1 if none is within reach. */
  private searchNearest(other: Body, x: number, y: number, z: number): number {
    const { hashSpot, hashNext, hashHead, hashOwner } = this;
    const hx = Math.round(x / HASH_CELL), hy = Math.round(y / HASH_CELL), hz = Math.round(z / HASH_CELL);
    let best = -1;
    let nearest = 2 * REACH * REACH;
    for (let i = hx - 1; i <= hx; i++) {
      for (let j = hy - 1; j <= hy; j++) {
        for (let k = hz - 1; k <= hz; k++) {
          for (let e = hashHead[hash(i, j, k, other.id)]; e >= 0; e = hashNext[e]) {
            const o = 3 * e;
            const dx = hashSpot[o] - x, dy = hashSpot[o + 1] - y, dz = hashSpot[o + 2] - z;
            const distance = dx * dx + dy * dy + dz * dz;
            if (distance >= nearest || hashOwner[e] !== other.id) continue;
            nearest = distance;
            best = this.hashVertex[e];
          }
        }
      }
    }
    return best;
  }

  /** Adds a contact between a contact point and the nearest surface around a vertex of another body. */
  private addPair(body: Body, other: Body, near: number, id: number, x: number, y: number, z: number, span: number): void {
    const { contactNormal, contactCell, contactWeight, cellWelded, jellyLoad } = this.pool;
    const mx = contactNormal[id * 3], my = contactNormal[id * 3 + 1], mz = contactNormal[id * 3 + 2];
    const { cell, uvw } = other.shape.embedding;
    const otherCell = other.firstCell + cell[near];
    if (cellWelded[contactCell[id]] && cellWelded[otherCell]) return;

    const { surfacePosition: p, ringStart, ringTriangles, seamless } = other;
    const corners = other.shape.surface.indices;
    const face = this.face;
    let nearest = Infinity;
    let ia = 0, ib = 0, ic = 0, fa = 0, fb = 0, fc = 0;
    let hub = seamless[this.descend(other, near, x, y, z)];
    for (let step = 0; step < 4; step++) {
      let improved = false;
      for (let r = ringStart[hub]; r < ringStart[hub + 1]; r++) {
        const t = ringTriangles[r] * 3;
        this.measureTriangle(other, t, x, y, z);
        if (this.triangle[0] >= nearest - SAME_POINT) continue;
        nearest = this.triangle[0];
        fa = this.triangle[1]; fb = this.triangle[2]; fc = this.triangle[3];
        ia = corners[t]; ib = corners[t + 1]; ic = corners[t + 2];
        improved = true;
      }
      const next = seamless[fa >= fb && fa >= fc ? ia : fb >= fc ? ib : ic];
      if (!improved || next === hub) break;
      hub = next;
    }
    if (nearest === Infinity) return;

    // The normals of all triangles that share the closest point tell the true side together. At a vertex
    // each must count by its angle there, or many slim triangles outvote one wide one.
    const atVertex = Math.max(fa, fb, fc) > 1 - 1e-6;
    hub = seamless[fa >= fb && fa >= fc ? ia : fb >= fc ? ib : ic];
    let sx = 0, sy = 0, sz = 0;
    for (let r = ringStart[hub]; r < ringStart[hub + 1]; r++) {
      const t = ringTriangles[r] * 3;
      this.measureTriangle(other, t, x, y, z);
      if (this.triangle[0] > nearest + SAME_POINT || !faceNormal(p, corners, t, face)) continue;
      const corner = seamless[corners[t]] === hub ? 0 : seamless[corners[t + 1]] === hub ? 1 : 2;
      const share = atVertex ? angleAt(p, corners[t + corner], corners[t + ((corner + 1) % 3)], corners[t + ((corner + 2) % 3)]) : 1;
      sx += share * face[0];
      sy += share * face[1];
      sz += share * face[2];
    }
    const at = this.pairCount;
    ia *= 3;
    ib *= 3;
    ic *= 3;
    let nx = x - fa * p[ia] - fb * p[ib] - fc * p[ic];
    let ny = y - fa * p[ia + 1] - fb * p[ib + 1] - fc * p[ic + 1];
    let nz = z - fa * p[ia + 2] - fb * p[ib + 2] - fc * p[ic + 2];
    const height = nx * sx + ny * sy + nz * sz;
    let gap = Math.sqrt(nearest);
    if (gap > 1e-4) {
      if (height < 0) gap = -gap;
      nx /= gap;
      ny /= gap;
      nz /= gap;
    } else {
      const length = Math.sqrt(sx * sx + sy * sy + sz * sz);
      if (length < 1e-6) return;
      gap = height / length;
      nx = sx / length;
      ny = sy / length;
      nz = sz / length;
    }
    if (gap > Math.min(REACH, 0.02 + (body.topSpeed + other.topSpeed) * span)) return;
    // Surfaces that look the same way lie side by side, like the skins of two slices. A contact that
    // already carries load is kept more readily, or points at an edge would flicker.
    if (nx * mx + ny * my + nz * mz > (jellyLoad[id] > 0 ? 0.6 : 0.3)) return;

    this.pairCells = ensure(this.pairCells, 2 * (at + 1));
    this.pairWeights = ensure(this.pairWeights, 16 * (at + 1));
    this.pairNormal = ensure(this.pairNormal, 3 * (at + 1));
    this.pairAnchor = ensure(this.pairAnchor, 3 * (at + 1));
    this.pairContact = ensure(this.pairContact, at + 1);
    this.pairContact[at] = id;
    this.pairSpeed = ensure(this.pairSpeed, at + 1);
    this.pairCells[2 * at] = contactCell[id];
    this.pairCells[2 * at + 1] = otherCell;
    for (let k = 0; k < 8; k++) this.pairWeights[16 * at + k] = contactWeight[8 * id + k];

    // The touched point, expressed in the cell of the vertex `near` through rest space.
    const rest = other.shape.surface.rest;
    const scale = 1 / other.shape.lattice.cellSize;
    const local = this.triangle;
    for (let k = 0; k < 3; k++) {
      const touched = fa * rest[ia + k] + fb * rest[ib + k] + fc * rest[ic + k];
      local[k] = uvw[near * 3 + k] + (touched - rest[near * 3 + k]) * scale;
      const world = fa * p[ia + k] + fb * p[ib + k] + fc * p[ic + k];
      this.pairAnchor[3 * at + k] = this.pool.contactPoint[3 * id + k] - world;
    }
    cornerWeights(local, 0, this.pairWeights, 16 * at + 8);
    this.pairNormal[3 * at] = nx;
    this.pairNormal[3 * at + 1] = ny;
    this.pairNormal[3 * at + 2] = nz;
    this.pointVelocity(contactCell[id], this.pairWeights, 16 * at, this.a);
    this.pointVelocity(otherCell, this.pairWeights, 16 * at + 8, this.b);
    const closing = (this.b[0] - this.a[0]) * nx + (this.b[1] - this.a[1]) * ny + (this.b[2] - this.a[2]) * nz;
    this.pairSpeed[at] = Math.max(0, closing);
    this.pairA[at] = body;
    this.pairB[at] = other;
    this.pairCount++;
  }

  private solvePairs(dt: number): void {
    const { a, b, pairWeights, pairCells, pairNormal, pairAnchor } = this;
    const { jellyLoad } = this.pool;
    for (let i = 0; i < this.pairCount; i++) {
      this.evaluate(pairCells[2 * i], pairWeights, 16 * i, a);
      this.evaluate(pairCells[2 * i + 1], pairWeights, 16 * i + 8, b);
      const nx = pairNormal[3 * i], ny = pairNormal[3 * i + 1], nz = pairNormal[3 * i + 2];
      const gap = (a[0] - b[0]) * nx + (a[1] - b[1]) * ny + (a[2] - b[2]) * nz;
      const id = this.pairContact[i];
      if (gap > TOUCHING) {
        jellyLoad[id] = 0;
        continue;
      }
      const bodyA = this.pairA[i], bodyB = this.pairB[i];
      const wa = bodyA.asleep ? 0 : a[6], wb = bodyB.asleep ? 0 : b[6];
      if (wa + wb === 0) continue;
      const normal = (a[0] - a[3] - b[0] + b[3]) * nx + (a[1] - a[4] - b[1] + b[4]) * ny + (a[2] - a[5] - b[2] + b[5]) * nz;
      const overlap = Math.max(0, -gap);
      const depth = Math.min(overlap, this.pairSpeed[i] * dt + Math.min(JELLY_RECOVERY * dt, JELLY_GIVE * overlap));
      this.pairSpeed[i] = Math.max(0, this.pairSpeed[i] - depth / dt);
      jellyLoad[id] += (depth - jellyLoad[id]) * LOAD_BLEND;
      let sx = a[0] - b[0] - pairAnchor[3 * i], sy = a[1] - b[1] - pairAnchor[3 * i + 1], sz = a[2] - b[2] - pairAnchor[3 * i + 2];
      const along = sx * nx + sy * ny + sz * nz;
      sx -= along * nx;
      sy -= along * ny;
      sz -= along * nz;
      const hold = friction(Math.sqrt(sx * sx + sy * sy + sz * sz), jellyLoad[id], JELLY_STATIC, JELLY_KINETIC);
      if (hold < 1) {
        pairAnchor[3 * i] += sx * (1 - hold);
        pairAnchor[3 * i + 1] += sy * (1 - hold);
        pairAnchor[3 * i + 2] += sz * (1 - hold);
      }
      const k = 1 / (wa + wb);
      const fx = (nx * depth - sx * hold) * k, fy = (ny * depth - sy * hold) * k, fz = (nz * depth - sz * hold) * k;
      if (wa > 0) this.apply(pairCells[2 * i], pairWeights, 16 * i, fx, fy, fz);
      if (wb > 0) this.apply(pairCells[2 * i + 1], pairWeights, 16 * i + 8, -fx, -fy, -fz);
      const speed = -normal / dt;
      const mover = bodyA.topSpeed > bodyB.topSpeed ? bodyA : bodyB;
      this.record(mover, Against.Jelly, speed, a[0], a[1], a[2]);
      (mover === bodyA ? bodyB : bodyA).sinceTouch[Against.Jelly] = 0;
    }
  }

  /** Calls `visit` for every pair of bodies that currently have a potential contact. */
  forEachLink(visit: (a: Body, b: Body) => void): void {
    for (let i = 0; i < this.pairCount; i++) {
      if (i === 0 || this.pairA[i] !== this.pairA[i - 1] || this.pairB[i] !== this.pairB[i - 1]) visit(this.pairA[i], this.pairB[i]);
    }
  }

  private record(body: Body, against: number, speed: number, x: number, y: number, z: number): void {
    if (body.sinceTouch[against] > TOUCH_MEMORY && speed > IMPACT_SPEED && body.sinceImpact > IMPACT_INTERVAL) {
      body.sinceImpact = 0;
      this.impacts.push({ bodyId: body.id, point: [x, y, z], speed, against: AGAINST_NAMES[against] });
    }
    body.sinceTouch[against] = 0;
  }

  /** Walks along the mesh from `vertex` to the vertex nearest to the point. */
  private descend(body: Body, vertex: number, x: number, y: number, z: number): number {
    const { ringStart, ringTriangles, seamless, surfacePosition: p } = body;
    const { indices } = body.shape.surface;
    this.place(body, vertex);
    let distance = Infinity;
    for (let step = 0; step < MAX_WALK; step++) {
      let next = vertex;
      const ring = seamless[vertex];
      for (let r = ringStart[ring]; r < ringStart[ring + 1]; r++) {
        for (let k = 0; k < 3; k++) {
          const v = indices[ringTriangles[r] * 3 + k];
          const o = v * 3;
          this.place(body, v);
          const d = (p[o] - x) ** 2 + (p[o + 1] - y) ** 2 + (p[o + 2] - z) ** 2;
          if (d < distance) {
            distance = d;
            next = v;
          }
        }
      }
      if (next === vertex) break;
      vertex = next;
    }
    return vertex;
  }

  /** Writes the closest point of a triangle to `this.triangle`. */
  private measureTriangle(body: Body, t: number, x: number, y: number, z: number): void {
    const { indices } = body.shape.surface;
    const a = indices[t], b = indices[t + 1], c = indices[t + 2];
    this.place(body, a);
    this.place(body, b);
    this.place(body, c);
    closestOnTriangle(body.surfacePosition, a * 3, b * 3, c * 3, x, y, z, this.triangle);
  }

  /** Computes the deformed position of one vertex, once per contact search. */
  private place(body: Body, vertex: number): void {
    if (body.vertexStamp[vertex] === this.stamp) return;
    body.vertexStamp[vertex] = this.stamp;
    const { cell, uvw } = body.shape.embedding;
    const o = vertex * 3;
    pointInCell(this.pool.x, this.pool.cells, body.firstCell + cell[vertex], uvw[o], uvw[o + 1], uvw[o + 2], body.surfacePosition, o);
  }

  private pointVelocity(cell: number, weights: Float64Array, at: number, out: Float64Array): void {
    const { v, cells } = this.pool;
    out[0] = out[1] = out[2] = 0;
    for (let k = 0; k < 8; k++) {
      const n = cells[cell * 8 + k] * 3;
      for (let axis = 0; axis < 3; axis++) out[axis] += weights[at + k] * v[n + axis];
    }
  }

  private evaluate(cell: number, weights: Float64Array, at: number, out: Float64Array): void {
    const { x, prev, invMass, cells } = this.pool;
    const c = cell * 8;
    let px = 0, py = 0, pz = 0, qx = 0, qy = 0, qz = 0, w = 0;
    for (let k = 0; k < 8; k++) {
      const n = cells[c + k];
      const i = n * 3;
      const b = weights[at + k];
      px += b * x[i];
      py += b * x[i + 1];
      pz += b * x[i + 2];
      qx += b * prev[i];
      qy += b * prev[i + 1];
      qz += b * prev[i + 2];
      w += b * b * invMass[n];
    }
    out[0] = px;
    out[1] = py;
    out[2] = pz;
    out[3] = qx;
    out[4] = qy;
    out[5] = qz;
    out[6] = w;
  }

  private apply(cell: number, weights: Float64Array, at: number, fx: number, fy: number, fz: number): void {
    const { x, invMass, cells } = this.pool;
    const c = cell * 8;
    for (let k = 0; k < 8; k++) {
      const n = cells[c + k];
      const s = weights[at + k] * invMass[n];
      x[n * 3] += s * fx;
      x[n * 3 + 1] += s * fy;
      x[n * 3 + 2] += s * fz;
    }
  }
}

/** Share of the tangential motion to undo, given the depth of the normal correction. */
function friction(slide: number, depth: number, rest: number, moving: number): number {
  if (slide <= rest * depth) return 1;
  return (moving * depth) / slide;
}

function outside(from: number, travel: number, limit: number): boolean {
  return Math.min(from, from - travel) > limit || Math.max(from, from - travel) < -limit;
}

export function boxesMeet(a: Body, b: Body, margin: number): boolean {
  for (let k = 0; k < 3; k++) if (a.low[k] > b.high[k] + margin || b.low[k] > a.high[k] + margin) return false;
  return true;
}

function inBox({ low, high }: Body, x: number, y: number, z: number): boolean {
  return (
    x > low[0] - REACH && x < high[0] + REACH && y > low[1] - REACH && y < high[1] + REACH && z > low[2] - REACH && z < high[2] + REACH
  );
}

function hash(i: number, j: number, k: number, body: number): number {
  return ((Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791) ^ Math.imul(body, 39916801)) >>> 0) & (HASH_SIZE - 1);
}

function finite(v: ArrayLike<number>): boolean {
  return Number.isFinite(v[0]) && Number.isFinite(v[1]) && Number.isFinite(v[2]);
}

function ensure<T extends Uint8Array | Uint32Array | Int32Array | Float64Array>(array: T, length: number): T {
  if (array.length >= length) return array;
  const grown = new (array.constructor as new (n: number) => T)(Math.max(length, 2 * array.length));
  grown.set(array);
  return grown;
}

/** Unit normal of the triangle whose corners start at `t`. Returns false if it has no area. */
function faceNormal(p: Float32Array, corners: Uint32Array, t: number, out: Float64Array): boolean {
  const a = corners[t] * 3, b = corners[t + 1] * 3, c = corners[t + 2] * 3;
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
  const area = Math.sqrt(x * x + y * y + z * z);
  if (area < 1e-10) return false;
  out[0] = x / area;
  out[1] = y / area;
  out[2] = z / area;
  return true;
}

/** The angle at vertex `a` of the triangle a, b, c. */
function angleAt(p: Float32Array, a: number, b: number, c: number): number {
  const ux = p[3 * b] - p[3 * a], uy = p[3 * b + 1] - p[3 * a + 1], uz = p[3 * b + 2] - p[3 * a + 2];
  const vx = p[3 * c] - p[3 * a], vy = p[3 * c + 1] - p[3 * a + 1], vz = p[3 * c + 2] - p[3 * a + 2];
  const length = Math.sqrt((ux * ux + uy * uy + uz * uz) * (vx * vx + vy * vy + vz * vz));
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy + uz * vz) / length)));
}

/** Writes squared distance and the barycentric weights of the closest point (Ericson 2005, 5.1.5). */
function closestOnTriangle(
  p: Float32Array, a: number, b: number, c: number, x: number, y: number, z: number, out: Float64Array,
): void {
  const abx = p[b] - p[a], aby = p[b + 1] - p[a + 1], abz = p[b + 2] - p[a + 2];
  const acx = p[c] - p[a], acy = p[c + 1] - p[a + 1], acz = p[c + 2] - p[a + 2];
  const apx = x - p[a], apy = y - p[a + 1], apz = z - p[a + 2];
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  const bpx = x - p[b], bpy = y - p[b + 1], bpz = z - p[b + 2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  const cpx = x - p[c], cpy = y - p[c + 1], cpz = z - p[c + 2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  const va = d3 * d6 - d5 * d4, vb = d5 * d2 - d1 * d6, vc = d1 * d4 - d3 * d2;
  let v = 0, w = 0;
  if (d1 <= 0 && d2 <= 0) {
    v = w = 0;
  } else if (d3 >= 0 && d4 <= d3) {
    v = 1;
  } else if (d6 >= 0 && d5 <= d6) {
    w = 1;
  } else if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    v = d1 / (d1 - d3);
  } else if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    w = d2 / (d2 - d6);
  } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    v = 1 - w;
  } else {
    const sum = va + vb + vc;
    if (sum !== 0) {
      v = vb / sum;
      w = vc / sum;
    }
  }
  const dx = apx - v * abx - w * acx, dy = apy - v * aby - w * acy, dz = apz - v * abz - w * acz;
  out[0] = dx * dx + dy * dy + dz * dz;
  out[1] = 1 - v - w;
  out[2] = v;
  out[3] = w;
}
