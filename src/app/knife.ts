import * as THREE from "three";
import type { CutPlane, ToolCollider } from "../core/types";
import type { Flavour, ToolVisual } from "../render";
import { vec3 } from "./lab";
import type { Bench, Pointer, Tool } from "./tool";

const LENGTH = 2.9;
/** Turns the blade away from the line of sight, so that its face shows. */
const SKEW = 0.2;
const TOP_SPEED = 9;
/** Share of the blade's speed that drags the jelly along. A wet edge slides more than it pulls. */
const DRAG = 0.2;
/** How far each side of a finished cut slides away from it, and how long that may take in seconds. */
const OPENING = 0.09;
const OPENING_TIME = 0.35;
/** Seconds in which an opening piece would cover the rest of its way. */
const OPENING_EASE = 0.08;
/** A push is only given ahead of its frame if that cannot come after the end of `OPENING_TIME`. The app counts no more seconds per frame. */
const LONGEST = 1 / 30;
/** Jelly closer to the edge than this may be reached in the next frame. */
const LEAD = 0.2;
/** Pointer travel in pixels that sets the direction of a stroke. */
const TRAIL = 14;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * The cutting edge is a straight line through `start + sweep * reach` with direction `along`.
 * It moves in direction `sweep`. Everything behind it, on the `-sweep` side, has been cut.
 */
interface Stroke {
  readonly start: THREE.Vector3;
  readonly along: THREE.Vector3;
  readonly sweep: THREE.Vector3;
  readonly normal: THREE.Vector3;
  reach: number;
  goal: number;
  /** Extent of the jelly met so far, measured along `sweep` from `start`. */
  far: number;
  readonly done: Set<number>;
  flavour: Flavour | null;
  size: number;
  tapped: boolean;
  /** Where the plane meets each piece now, if that was worked out after the last step. */
  readonly spans: Map<number, Span | null>;
}

/** Extent along `sweep` of the surface near the plane. */
interface Span {
  readonly near: number;
  readonly far: number;
}

/** Returns null when the piece lies on one side of the plane. */
function spanOf(s: Stroke, p: Float32Array): Span | null {
  const { x: sx, y: sy, z: sz } = s.start, { x: nx, y: ny, z: nz } = s.normal, { x: wx, y: wy, z: wz } = s.sweep;
  let near = Infinity, far = -Infinity, sides = 0;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]! - sx, y = p[i + 1]! - sy, z = p[i + 2]! - sz;
    const off = x * nx + y * ny + z * nz;
    sides |= off > 0 ? 1 : 2;
    if (off > 0.05 || off < -0.05) continue;
    const t = x * wx + y * wy + z * wz;
    if (t < near) near = t;
    if (t > far) far = t;
  }
  return sides === 3 ? { near, far } : null;
}

export function createKnife({ lab, view, audio, stage }: Bench): Tool {
  const point = new THREE.Vector3(0, 1.9, 0);
  const along = new THREE.Vector3(0, 0, -1);
  const rise = UP.clone();
  let depthAnchor = new THREE.Vector3(0, 0.6, 0);
  let trail: Pointer[] = [];
  let pressed = false;
  let stroke: Stroke | null = null;
  let opening: { readonly id: number; readonly from: THREE.Vector3; readonly away: THREE.Vector3; left: number }[] = [];
  /** Whether the pieces have had their push for the next step already. */
  let pushed = false;
  let speed = 0;
  let shown = false;
  let learned = false;
  let visual: ToolVisual = { type: "none" };
  let colliders: ToolCollider[] = [];

  /** Blade axes for a pointer that moves by (dx, dy) pixels. */
  function axes(at: Pointer, dx: number, dy: number) {
    const right = new THREE.Vector3().crossVectors(view.forward(), UP).normalize();
    const screenUp = new THREE.Vector3().crossVectors(right, view.forward());
    const move = right.multiplyScalar(dx).addScaledVector(screenUp, -dy).normalize();
    const steep = Math.abs(dy) / Math.hypot(dx, dy);
    const edge = view.ray(at.x, at.y).direction.clone().setY(0).normalize().applyAxisAngle(UP, SKEW * steep);
    const sweep = move.addScaledVector(edge, -move.dot(edge)).normalize();
    return { along: edge, sweep };
  }

  function begin(at: Pointer): void {
    const first = trail[0]!;
    const hit = lab.hit(view.ray(at.x, at.y));
    if (!hit) return;
    const { along: edge, sweep } = axes(at, at.x - first.x, at.y - first.y);
    const start = new THREE.Vector3(...hit.point);
    depthAnchor.copy(start);
    stroke = {
      start,
      along: edge,
      sweep,
      normal: new THREE.Vector3().crossVectors(edge, sweep).normalize(),
      reach: -0.12,
      goal: 0,
      far: -Infinity,
      done: new Set(),
      flavour: null,
      size: 0,
      tapped: false,
      spans: new Map(),
    };
    expect(stroke);
  }

  const planeOf = (s: Stroke): CutPlane => ({ origin: vec3(s.start), normal: vec3(s.normal), roughness: 0, seed: 1 });

  /** Has the cuts of the next frame worked out. Jelly that rests will still be the same when the edge gets there. */
  function expect(s: Stroke): void {
    s.spans.clear();
    for (const [id, { state, surface }] of lab.pieces) {
      if (s.done.has(id)) continue;
      const span = spanOf(s, surface.position);
      s.spans.set(id, span);
      if (!span || (s.reach > span.far && s.goal > span.far + 0.3)) continue;
      if (span.near - s.reach < LEAD || state.velocity.every((v) => v === 0)) lab.expectCut(id, planeOf(s));
    }
  }

  /** Cuts each piece the moment the edge reaches it. The parts stay joined ahead of the edge. */
  function meet(s: Stroke): void {
    for (const [id, piece] of [...lab.pieces]) {
      if (s.done.has(id) || lab.pieces.size >= lab.maxPieces) continue;
      const known = s.spans.get(id);
      const span = known === undefined ? spanOf(s, piece.surface.position) : known;
      if (!span || s.reach < span.near || (s.reach > span.far && s.goal > span.far + 0.3)) continue;
      const { far } = span;
      const parts = lab.cut(id, planeOf(s), true);
      s.done.add(id);
      for (const part of parts) s.done.add(part.state.id);
      if (parts.length === 0) continue;
      s.far = Math.max(s.far, far);
      s.size = Math.max(s.size, piece.size);
      audio.expect("part", s.size);
      s.flavour = piece.flavour;
      learned = true;
    }
    s.spans.clear();
  }

  function open(s: Stroke): void {
    const across = s.normal.clone().setY(0);
    for (const id of s.done) {
      if (!lab.pieces.has(id)) continue;
      const from = lab.centre(id);
      const side = Math.sign(from.clone().sub(s.start).dot(s.normal));
      opening.push({ id, from, away: across.clone().multiplyScalar(side), left: OPENING_TIME });
    }
  }

  /** Slides the pieces of finished cuts apart, whatever their weight and shape. */
  function part(dt: number): void {
    opening = opening.filter((o) => (o.left -= dt) > 0 && lab.pieces.has(o.id));
    if (!pushed) push();
    pushed = false;
  }

  function push(): void {
    for (const { id, from, away } of opening) {
      const reach = away.length();
      if (reach < 0.3) continue;
      const moved = lab.centre(id).sub(from).dot(away) / reach;
      const speed = lab.velocity(id).dot(away) / reach;
      const missing = (OPENING * reach - moved) / OPENING_EASE - speed;
      lab.push(id, away.clone().multiplyScalar(missing / reach));
    }
  }

  function advance(s: Stroke, dt: number): void {
    const edgeHeight = s.start.y + s.sweep.y * s.goal;
    const limit = s.sweep.y < -0.05 && edgeHeight < 0.012 ? (0.012 - s.start.y) / s.sweep.y : s.goal;
    const step = Math.min(limit - s.reach, TOP_SPEED * dt);
    if (step > 0) s.reach += step * Math.min(1, 24 * dt + 0.1);
    speed = Math.max(0, step) / Math.max(dt, 1e-3);
    meet(s);
    const { start, sweep, normal } = s;
    const onTable = s.reach >= limit - 0.03 && limit !== s.goal;
    const passed = onTable ? Infinity : s.reach;
    lab.physics.releaseWelds((x, y, z) => {
      const a = x - start.x, b = y - start.y, c = z - start.z;
      return Math.abs(a * normal.x + b * normal.y + c * normal.z) < 0.2 && a * sweep.x + b * sweep.y + c * sweep.z < passed;
    });
    if (onTable && !s.tapped) {
      s.tapped = true;
      audio.knifeTap(view.pan(point));
    }
    if (s.far > -Infinity && passed > s.far + 0.02) {
      finish(s);
      stroke = onTable ? s : null;
      trail = trail.slice(-1);
    }
  }

  function finish(s: Stroke): void {
    const { start, normal } = s;
    lab.physics.releaseWelds((x, y, z) => Math.abs((x - start.x) * normal.x + (y - start.y) * normal.y + (z - start.z) * normal.z) < 0.6);
    open(s);
    audio.part(s.size, view.pan(point));
    if (s.flavour) stage.splash(vec3(point), vec3(s.sweep), 0.12, s.flavour);
    s.far = -Infinity;
  }

  return {
    hint: "Swipe across the jelly to slice it, in any direction",
    get learned() {
      return learned;
    },
    get visual() {
      return visual;
    },
    get colliders() {
      return colliders;
    },
    squish: 0,
    get slice() {
      return stroke && stroke.far > -Infinity ? Math.min(1, 0.15 + speed / 5) : 0;
    },
    press(at) {
      pressed = true;
      trail = [{ ...at }];
      const hit = lab.hit(view.ray(at.x, at.y));
      if (hit) depthAnchor.set(...hit.point);
      return true;
    },
    drag(at) {
      if (!pressed) return;
      if (stroke) {
        const onPlane = view.onFacingPlane(at.x, at.y, stroke.start);
        stroke.goal = Math.max(stroke.goal, onPlane.sub(stroke.start).dot(stroke.sweep));
        return;
      }
      const last = trail.at(-1)!;
      const gap = Math.hypot(at.x - last.x, at.y - last.y);
      const steps = Math.max(1, Math.ceil(gap / 8));
      for (let i = 1; i <= steps && !stroke; i++) {
        const sample = { x: last.x + ((at.x - last.x) * i) / steps, y: last.y + ((at.y - last.y) * i) / steps };
        trail.push(sample);
        while (trail.length > 2 && Math.hypot(sample.x - trail[1]!.x, sample.y - trail[1]!.y) > TRAIL) trail.shift();
        if (Math.hypot(sample.x - trail[0]!.x, sample.y - trail[0]!.y) >= TRAIL) begin(sample);
      }
      if (stroke) this.drag(at);
    },
    lift() {
      // The blade trails the pointer. A swipe that went all the way through counts, however fast it was.
      if (stroke && stroke.far > -Infinity && stroke.goal > stroke.far) finish(stroke);
      pressed = false;
      stroke = null;
      speed = 0;
    },
    expect() {
      if (stroke) return expect(stroke);
      // Nothing else moves the pieces of a finished cut, so the worker can do the next step if it knows this push now.
      if (opening.length === 0 || opening.some((o) => o.left <= LONGEST || !lab.pieces.has(o.id))) return;
      push();
      pushed = true;
      lab.partner.promise(null);
    },
    update(dt, at) {
      part(dt);
      if (!at && !pressed) {
        shown = false;
        visual = { type: "none" };
        colliders = [];
        return;
      }
      const ease = shown ? 1 - Math.exp(-28 * dt) : 1;
      shown = true;
      if (stroke) {
        const s: Stroke = stroke;
        advance(s, dt);
        point.copy(s.start).addScaledVector(s.sweep, s.reach);
        along.lerp(s.along, ease).normalize();
        rise.copy(s.sweep).negate();
      } else if (at) {
        const hover = view.onFacingPlane(at.x, at.y, depthAnchor);
        hover.y = Math.max(0.05, hover.y);
        const first = trail[0];
        const travel = pressed && first ? Math.hypot(at.x - first.x, at.y - first.y) : 0;
        const pose = travel > 3 ? axes(at, at.x - first!.x, at.y - first!.y) : axes(at, 0, 1);
        point.lerp(hover, ease);
        along.lerp(pose.along, ease).normalize();
        rise.lerp(pose.sweep.negate(), ease);
      }
      rise.addScaledVector(along, -rise.dot(along)).normalize();
      const edge = point.clone().addScaledVector(along, LENGTH * 0.36);
      visual = { type: "knife", edge: vec3(edge), along: vec3(along), rise: vec3(rise), length: LENGTH };
      const normal = new THREE.Vector3().crossVectors(along, rise);
      colliders = stroke
        ? [{
            type: "slab",
            center: vec3(edge.clone().addScaledVector(rise, 0.3)),
            velocity: vec3(rise.clone().multiplyScalar(-DRAG * Math.min(speed, TOP_SPEED))),
            axisX: vec3(along),
            axisY: vec3(rise),
            axisZ: vec3(normal),
            halfExtents: [LENGTH / 2, 0.29, 0.014],
          }]
        : [];
    },
  };
}
