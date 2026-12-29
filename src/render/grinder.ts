import { GRINDER } from "../core/grinder";
import type { Vec3 } from "../core/types";
import { clamp, lerp, Quaternion, smoothstep, Vector3, type Box3 } from "../core/vector";
import { arc, box, capsule, crease, cylinder, Form, join, lathe, rectangle, roundedBox, sheet, tube, type Spot } from "./forms";
import { BYTES, COLOURS, Texture, type Shader } from "./gl";
import type { Group, Things } from "./things";

export interface GrinderVisual {
  /** Middle of its foot, see GRINDER in core. */
  position: Vec3;
  /** Angle of the rollers in radians. */
  turn: number;
  /** 0 to 1, how hard it is working. It shakes. */
  load: number;
  /** 0 = gone, 1 = in place. */
  presence: number;
}

const { mouth, throat, rollers, body, chute } = GRINDER;
/** Highest point, the rolled rim of the funnel. */
const HEIGHT = mouth.y + 0.05;
const SHEET = 0.03;
const BODY_CORNER = 0.2;
const ROLLER_LENGTH = 2 * throat.half - 0.06;
const X = new Vector3(1, 0, 0), Z = new Vector3(0, 0, 1);

/** One level of a rounded square shell. `shade` darkens places that little light reaches. */
interface Level {
  half: number;
  corner: number;
  y: number;
  shade?: number;
}

interface Opening {
  halfWidth: number;
  low: number;
  high: number;
}

/** Outline of a rounded square, counter-clockwise seen from above, starting in the middle of the +z side. */
function outline(half: number, corner: number, stops: readonly number[]): Spot[] {
  const ARC = 10;
  const flat = half - corner;
  const side = stops.map((s) => clamp(s, -1, 1) * flat);
  const points: Spot[] = [];
  for (let quarter = 0; quarter < 4; quarter++) {
    const a = (quarter * Math.PI) / 2;
    const turned = (x: number, z: number) => points.push([x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)]);
    for (const x of side) turned(x, half);
    for (let i = 1; i < ARC; i++) {
      const b = (i / ARC) * (Math.PI / 2);
      turned(flat + corner * Math.sin(b), flat + corner * Math.cos(b));
    }
  }
  return points;
}

/**
 * Skin stretched over rounded squares, from the first level to the last. Seen from outside when they go up.
 * `bow` bends the normals of the flat sides outwards, because real sheet is never flat and would not mirror as one tone.
 */
function shell(levels: readonly Level[], { opening, bow = 0 }: { opening?: Opening; bow?: number } = {}): Form {
  const w = opening ? opening.halfWidth / (levels[0]!.half - levels[0]!.corner) : 0.5;
  const stops = [-1, -w, 0, w, 1];
  const positions: number[] = [], tints: number[] = [], uvs: number[] = [], indices: number[] = [];
  let around = 0;
  for (const { half, corner, y, shade = 1 } of levels) {
    const ring = outline(half, corner, stops);
    around = ring.length;
    for (const [x, z] of ring) {
      positions.push(x, y, z);
      tints.push(shade, shade, shade);
      uvs.push(Math.abs(x) > Math.abs(z) ? z : x, y);
    }
  }
  for (let level = 0; level + 1 < levels.length; level++) {
    for (let i = 0; i < around; i++) {
      if (opening && (i === 1 || i === 2) && levels[level]!.y >= opening.low - 1e-6 && levels[level + 1]!.y <= opening.high + 1e-6) continue;
      const a = level * around + i, b = level * around + ((i + 1) % around);
      indices.push(a, b, b + around, a, b + around, a + around);
    }
  }
  const form = new Form(new Float32Array(positions), new Float32Array(), new Float32Array(uvs), indices).smooth(), { position, normal } = form;
  form.tints = new Float32Array(tints);
  if (bow === 0) return form;
  const n = new Vector3();
  for (let i = 0; i < position.length; i += 3) {
    n.fromArray(normal, i);
    if (Math.abs(n.x) > Math.abs(n.z)) n.z += bow * position[i + 2]!;
    else n.x += bow * position[i]!;
    n.y += bow * 0.4 * (position[i + 1]! - levels[0]!.y);
    n.normalize().writeTo(normal, i);
  }
  return form;
}

/** Levels that round an edge at height `y`, over a radius `r`, between two shells. */
function rounded(half: number, corner: number, y: number, r: number, up: boolean): Level[] {
  return Array.from({ length: 6 }, (_, i) => {
    const a = (i / 5) * (Math.PI / 2);
    const inset = r * (1 - (up ? Math.cos(a) : Math.sin(a)));
    return { half: half - inset, corner: Math.max(corner - inset, 0.01), y: up ? y - r + r * Math.sin(a) : y + r - r * Math.cos(a) };
  });
}

/** A tube that follows a rounded square. */
function rim(half: number, corner: number, y: number, thickness: number): Form {
  return tube(outline(half, corner, [-1, -0.5, 0, 0.5, 1]).map(([x, z]) => new Vector3(x, y, z)), true, 240, thickness, 14);
}

/** Toothed discs side by side on an axle along z, each a little turned against the one before. The teeth lean clockwise for 1. */
function roller(direction: 1 | -1): Form {
  const TEETH = 11, DISCS = 5;
  const outer = rollers.radius, root = rollers.radius * 0.74;
  const width = ROLLER_LENGTH / DISCS;
  const points: Spot[] = [];
  for (let t = 0; t < TEETH; t++) {
    const at = (part: number, r: number): Spot => {
      const a = direction * ((t + part) / TEETH) * 2 * Math.PI;
      return [Math.cos(a) * r, Math.sin(a) * r];
    };
    // The bite is steep in front and long and hollow behind.
    points.push(at(0, root), at(0.05, root * 1.05), at(0.13, outer * 0.97), at(0.17, outer), at(0.3, outer * 0.99));
    for (let i = 1; i <= 7; i++) points.push(at(0.3 + 0.09 * i, root + (outer * 0.99 - root) * (1 - i / 7) ** 1.7));
  }
  const bevel = 0.014, disc = sheet(points, [], { depth: width - 0.03 - 2 * bevel, bevel: { size: bevel, depth: bevel, steps: 2, inset: bevel } });
  const discs = Array.from({ length: DISCS }, (_, i) =>
    disc.clone().turn(2, (direction * i * 2 * Math.PI) / TEETH / 3).move(0, 0, -ROLLER_LENGTH / 2 + i * width + 0.015 + bevel));
  const axle = cylinder(root * 0.86, root * 0.86, ROLLER_LENGTH, 40).turn(0, Math.PI / 2).apart();
  const whole = crease(join([...discs, axle]), 0.6), { position } = whole;
  whole.tints = Float32Array.from(position, (_, i) => {
    const at = i - (i % 3);
    return lerp(0.1, 1, smoothstep(Math.hypot(position[at]!, position[at + 1]!), root * 0.86, outer));
  });
  return whole;
}

/** Rounded rectangle with a rounded hole, for the frame of the chute and the badge. */
function plate(halfWidth: number, halfHeight: number, radius: number, border: number, depth: number, bevel: number): Form {
  const trace = (w: number, h: number, r: number): Spot[] => [
    [-w + r, -h], ...arc(w - r, -h + r, r, -Math.PI / 2, 0, 20), ...arc(w - r, h - r, r, 0, Math.PI / 2, 20),
    ...arc(-w + r, h - r, r, Math.PI / 2, Math.PI, 20), ...arc(-w + r, -h + r, r, Math.PI, 1.5 * Math.PI, 20),
  ];
  const hole = border > 0 ? [trace(halfWidth - border, halfHeight - border, Math.max(radius - border, 0.02))] : [];
  return sheet(trace(halfWidth, halfHeight, radius), hole, { depth, bevel: { size: bevel, depth: bevel, steps: 4, inset: bevel } });
}

function badgeTexture(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 320;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#5e0b15";
  context.fillRect(0, 0, 1024, 320);
  context.strokeStyle = context.fillStyle = "#f3e2b8";
  context.lineWidth = 6;
  context.beginPath();
  context.roundRect(26, 26, 972, 268, 60);
  context.stroke();
  context.textAlign = "center";
  context.font = "italic 700 138px Georgia, serif";
  context.fillText("Jelly Mill", 512, 176);
  context.font = "600 42px Georgia, serif";
  context.letterSpacing = "10px";
  context.fillText("No. 7  ·  KITCHEN WORKS", 517, 246);
  return new Texture(1024, 320, { format: COLOURS, filter: "copies", reads: 8 }).fill(canvas);
}

/** Worn sheet steel: fine scratches along v, broad soft bands and a few dents of tone. */
function spunTexture(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#c4c4c4";
  context.fillRect(0, 0, 512, 512);
  for (const [x, wide, shade] of [[60, 90, 235], [170, 60, 150], [260, 110, 225], [390, 80, 140], [470, 60, 215]] as const) {
    const band = context.createLinearGradient(x - wide, 0, x + wide, 0);
    band.addColorStop(0, `rgba(${shade},${shade},${shade},0)`);
    band.addColorStop(0.5, `rgba(${shade},${shade},${shade},0.55)`);
    band.addColorStop(1, `rgba(${shade},${shade},${shade},0)`);
    context.fillStyle = band;
    context.fillRect(0, 0, 512, 512);
  }
  for (let i = 0; i < 2200; i++) {
    const shade = 120 + 135 * Math.random();
    context.fillStyle = `rgba(${shade},${shade},${shade},0.2)`;
    context.fillRect(Math.random() * 512, Math.random() * 512 - 200, 0.5 + 0.6 * Math.random(), 200 + 300 * Math.random());
  }
  return new Texture(512, 512, { format: BYTES, filter: "copies", repeats: true }).fill(canvas);
}

/** An enamelled kitchen grinder. Its working parts have exactly the sizes that physics uses. */
export class Grinder {
  readonly group: Group;
  private readonly left: Group;
  private readonly right: Group;
  private readonly crank: Group;
  private readonly nuts: readonly Group[];
  private clock = 0;

  constructor(things: Things) {
    this.group = things.group();
    const badge = badgeTexture(), spun = spunTexture();
    const enamel = things.stuff({ colour: 0xf0e2c0, rough: 0.38, coat: 1, coatRough: 0.06, isTinted: true });
    const steel = things.stuff({ colour: 0xd2d5d8, metal: 1, rough: 0.27, isTinted: true, hasTwoSides: true, picture: spun, scratches: spun });
    const toothed = things.stuff({ colour: 0xa4a9ae, metal: 1, rough: 0.4, isTinted: true, scratches: spun });
    const brass = things.stuff({ colour: 0xd9a84a, metal: 1, rough: 0.2 });
    const inside = things.stuff({ colour: 0x4c4e50, metal: 0.7, rough: 0.55, isTinted: true, hasTwoSides: true });
    const red = things.stuff({ colour: 0xffffff, picture: badge, rough: 0.3, coat: 1, coatRough: 0.08 });
    const wood = things.stuff({ colour: 0x7d1a1f, rough: 0.35, coat: 0.9, coatRough: 0.12 });
    const rubber = things.stuff({ colour: 0x2b2826, rough: 0.7 });
    const black = things.stuff({ colour: 0x050505, rough: 1, isBlack: true });
    const add = (form: Form, stuff: Shader, group: Group = this.group) => things.add(form, stuff, group);

    // Body: a foot that flares, straight walls with the opening of the chute, and a rounded shoulder.
    const opening = { halfWidth: chute.halfWidth, low: chute.y - chute.halfHeight, high: chute.y + chute.halfHeight };
    add(shell([
      { half: body.half + 0.09, corner: BODY_CORNER + 0.07, y: 0.045, shade: 0.55 },
      { half: body.half + 0.1, corner: BODY_CORNER + 0.08, y: 0.065, shade: 0.75 },
      { half: body.half + 0.1, corner: BODY_CORNER + 0.08, y: 0.1, shade: 0.9 },
      { half: body.half + 0.07, corner: BODY_CORNER + 0.05, y: 0.125 },
      { half: body.half + 0.015, corner: BODY_CORNER + 0.01, y: 0.14 },
    ]), enamel);
    add(shell([
      { half: body.half, corner: BODY_CORNER, y: 0.12, shade: 0.72 },
      { half: body.half, corner: BODY_CORNER, y: opening.low, shade: 0.84 },
      { half: body.half, corner: BODY_CORNER, y: opening.high, shade: 0.9 },
      { half: body.half, corner: BODY_CORNER, y: 0.95, shade: 0.8 },
      ...rounded(body.half, BODY_CORNER, body.top, 0.06, true).map((level) => ({ ...level, shade: 0.68 })),
      { half: throat.half + 0.02, corner: 0.1, y: body.top + 0.004, shade: 0.45 },
    ], { opening, bow: 0.3 }), enamel);
    add(rim(body.half + 0.004, BODY_CORNER, 0.155, 0.017), brass);
    add(rim(body.half + 0.002, BODY_CORNER, body.top - 0.085, 0.013), brass);
    for (const x of [-1, 1]) for (const z of [-1, 1]) {
      add(cylinder(0.1, 0.115, 0.06, 32).move(x * (body.half - 0.1), 0.03, z * (body.half - 0.1)), rubber);
    }

    // Funnel: the inner sheet lies exactly where the jelly slides, the outer one gives it thickness.
    const wall = (t: number): Level => ({
      half: lerp(throat.half, mouth.half, t),
      corner: lerp(0.05, 0.12, t),
      y: lerp(throat.y, mouth.y, t),
      shade: lerp(0.42, 1, t ** 0.6),
    });
    const steps = Array.from({ length: 9 }, (_, i) => i / 8);
    const inner = steps.map(wall);
    add(shell(inner, { bow: -0.25 }), steel);
    add(shell([{ half: throat.half, corner: 0.05, y: 1.0, shade: 0.06 }, { half: throat.half, corner: 0.05, y: throat.y, shade: 0.34 }]), steel);
    add(shell([
      { half: throat.half + SHEET, corner: 0.08, y: body.top - 0.03, shade: 0.6 },
      ...inner.map((level, i) => ({ ...level, half: level.half + SHEET, corner: level.corner + SHEET, shade: 0.62 + 0.38 * steps[i]! })),
    ], { bow: 0.45 }), steel);
    add(rim(mouth.half + SHEET / 2, 0.135, mouth.y + 0.012, 0.036), steel);
    add(shell([
      { half: throat.half + 0.13, corner: 0.16, y: body.top - 0.005, shade: 0.8 },
      { half: throat.half + 0.13, corner: 0.16, y: body.top + 0.03 },
      { half: throat.half + 0.115, corner: 0.15, y: body.top + 0.045 },
      { half: throat.half + 0.02, corner: 0.08, y: body.top + 0.05 },
    ]), brass);

    add(rectangle(2 * throat.half + 0.06, 2 * throat.half + 0.06).turn(0, -Math.PI / 2).move(0, 1.01, 0), black);

    // Rollers, with brass bearings that show on the front.
    this.left = things.group(this.group);
    this.right = things.group(this.group);
    this.nuts = ([[this.left, -1], [this.right, 1]] as const).map(([group, side]) => {
      group.place.set(side * rollers.offset, rollers.y, 0);
      add(roller(side < 0 ? 1 : -1), toothed, group);
      const nut = things.group(this.group), x = side * rollers.offset, y = rollers.y - 0.17, z = body.half + 0.005;
      add(lathe([[0.108, 0], [0.105, 0.012], [0.09, 0.025], [0.075, 0.03], [0.06, 0.03], [0.05, 0.035], [0, 0.035]], 48).turn(0, Math.PI / 2).move(x, y, z), brass);
      nut.place.set(x, y, z);
      add(cylinder(0.036, 0.038, 0.03, 6).turn(0, Math.PI / 2).move(0, 0, 0.045), toothed, nut);
      return nut;
    });

    // Chute: a dark hollow with a sloping floor behind a brass frame, and a short steel lip.
    const { halfWidth: cw, halfHeight: ch } = chute;
    const back = 0.05, front = chute.z + 0.005;
    const corners: number[][] = [];
    const face = (a: number[], b: number[], c: number[], d: number[], near: number, deep: number) => {
      const shades = [near, near, deep, deep];
      [a, b, c, a, c, d].forEach((p, i) => corners.push([...p, ...Array(3).fill(shades[[0, 1, 2, 0, 2, 3][i]!]!)]));
    };
    const [l, r] = [-cw, cw], low = chute.y - ch, high = chute.y + ch;
    face([l, low, front], [r, low, front], [r, low + 0.26, back], [l, low + 0.26, back], 0.75, 0);
    face([l, high, front], [r, high, front], [r, high, back], [l, high, back], 0.1, 0);
    face([l, low, front], [l, high, front], [l, high, back], [l, low, back], 0.4, 0);
    face([r, low, front], [r, high, front], [r, high, back], [r, low, back], 0.4, 0);
    face([l, low, back], [r, low, back], [r, high, back], [l, high, back], 0, 0);
    const hollow = new Form(new Float32Array(corners.flatMap((c) => c.slice(0, 3))), new Float32Array(), new Float32Array(2 * corners.length), null).smooth();
    hollow.tints = new Float32Array(corners.flatMap((c) => c.slice(3)));
    add(hollow, inside);
    add(plate(cw + 0.055, ch + 0.055, 0.075, 0.06, 0.03, 0.012).move(0, chute.y, chute.z - 0.005), brass);
    add(box([2 * cw - 0.03, 0.014, 0.16], [12, 1, 8]).bend(([x, y, z]) => {
      const out = (z + 0.08) / 0.16;
      return [x, y + low + 0.012 - 0.05 * out ** 2, chute.z - 0.02 + 0.16 * out];
    }).smooth(), steel);

    const board = 0.27;
    add(plate(board, 0.078, 0.045, 0, 0.012, 0.006).move(0, 0.842, body.half - 0.002), brass);
    add(rectangle(2 * board - 0.03, 0.128).move(0, 0.842, body.half + 0.0175), red);

    // Hand crank on the far side.
    const crank = (this.crank = things.group(this.group));
    crank.place.set(-body.half - 0.02, 0.72, 0);
    add(cylinder(0.13, 0.15, 0.06, 40).turn(2, Math.PI / 2), brass, crank);
    add(cylinder(0.05, 0.05, 0.2, 24).turn(2, Math.PI / 2).move(-0.1, 0, 0), toothed, crank);
    add(roundedBox([0.05, 0.6, 0.1], 4, 0.022).move(-0.19, 0.25, 0), toothed, crank);
    add(cylinder(0.03, 0.03, 0.12, 20).turn(2, Math.PI / 2).move(-0.25, 0.49, 0), brass, crank);
    add(capsule(0.068, 0.16, 12, 28).turn(2, Math.PI / 2).move(-0.4, 0.49, 0), wood, crank);
    this.set(null, 0);
  }

  /** Call `settle` of the things after that. */
  set(visual: GrinderVisual | null, dt: number): void {
    this.group.isShown = visual !== null && visual.presence > 0;
    if (!visual) return;
    const { position, turn, load, presence } = visual;
    this.clock += dt;
    const shake = 0.007 * load;
    this.group.place.set(
      position[0] + shake * Math.sin(this.clock * 71),
      position[1] - (1 - presence) * HEIGHT + 0.6 * shake * Math.abs(Math.sin(this.clock * 53)),
      position[2] + shake * Math.sin(this.clock * 61 + 1));
    this.group.turn.setFromAxisAngle(X, 0.5 * shake * Math.sin(this.clock * 47)).multiply(new Quaternion().setFromAxisAngle(Z, 0.7 * shake * Math.sin(this.clock * 59)));
    [this.left, this.right].forEach((roller, i) => {
      roller.turn.setFromAxisAngle(Z, i === 0 ? -turn : turn);
      this.nuts[i]!.turn.copy(roller.turn);
    });
    this.crank.turn.setFromAxisAngle(X, turn * 0.5);
  }

  /** Grows a box so that it holds the machine too. */
  extend(box: Box3): void {
    if (!this.group.isShown) return;
    const { x, y, z } = this.group.place;
    const half = mouth.half + SHEET;
    box.expandByPoint(new Vector3(x - half, 0, z - half)).expandByPoint(new Vector3(x + half, Math.max(y + HEIGHT, 0), z + half));
  }
}
