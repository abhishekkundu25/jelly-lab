// URL: ?mould=pudding|all &yaw=30 &pitch=20 &zoom=1 &wire=1 &cells=1 &deform=0..1
//      &cuts=N &rough=0.05 &seed=1 &gap=0.3 (exploded pieces) &plane=ox,oy,oz,nx,ny,nz (first cut)
//      &plain=1 (one colour, to look for seams) &gloss=0.05 &flat=1 &cell=0.17 &tx,ty,tz (camera target)
import { cutBody, createMould, deformSurface } from "../src/geometry/index.ts";
import { Camera } from "../src/core/camera.ts";
import type { BodyShape, BodyState, CutPlane, MouldId, Vec3 } from "../src/core/types.ts";
import { lerp, Vector3 } from "../src/core/vector.ts";
import { lightOf } from "../src/render/things.ts";
import { Viewer } from "./viewer.ts";

const query = new URLSearchParams(location.search);
const number = (name: string, fallback: number): number => Number(query.get(name) ?? fallback);
const ids: MouldId[] = ["pudding", "ring", "dome", "cube", "heart", "star", "bear"];
const chosen = (query.get("mould") ?? "pudding") as MouldId | "all";

const camera = new Camera(32, innerWidth / innerHeight, 0.05, 100);
const viewer = new Viewer(camera, new Vector3(0.125, 0.14, 0.17), { gloss: number("gloss", 0.18), isFlat: query.has("flat") });

const colours = [0xd8283c, 0xe0a020, 0x2f9e5a, 0x3a78d8, 0xa04ad0, 0xd0603a, 0x40b0b0, 0xc04080];

function show(shape: BodyShape, position: Float32Array, offset: Vec3, colour: number): void {
  const { kind, indices } = shape.surface, out = { position: new Float32Array(kind.length * 3), normal: new Float32Array(kind.length * 3) };
  deformSurface(shape, position, out);
  const skin = lightOf(colour).toArray(), tint = Float32Array.from(out.position, (_, i) => lerp(skin[i % 3]!, 1, kind[Math.floor(i / 3)] === 0 || query.has("plain") ? 0 : 0.35));
  out.position.forEach((v, i) => (out.position[i] = v + offset[i % 3]!));
  viewer.show(out, { ...out, colour: tint, indices });
  const corner = (list: Float32Array, i: number) => list.subarray(3 * i, 3 * i + 3);
  // A little towards the outside, or the solid would hide them.
  const raised = (i: number) => Array.from(corner(out.position, i), (v, k) => v + 0.002 * out.normal[3 * i + k]!);
  if (query.has("wire"))
    viewer.showLines(shape, Array.from(indices).flatMap((v, i) => [...raised(v), ...raised(indices[i % 3 === 2 ? i - 2 : i + 1]!)]), [0, 0, 0]);
  if (query.has("cells")) viewer.showLines(position, latticeLines(shape, position, offset), [1, 0.88, 0.5]);
}

function latticeLines(shape: BodyShape, position: Float32Array, offset: Vec3): number[] {
  const points: number[] = [];
  const { cells } = shape.lattice;
  for (let c = 0; c < cells.length; c += 8) {
    for (let corner = 0; corner < 8; corner++) {
      for (const bit of [1, 2, 4]) {
        if (corner & bit) continue;
        for (const node of [cells[c + corner]!, cells[c + corner + bit]!]) for (let k = 0; k < 3; k++) points.push(position[3 * node + k]! + offset[k]!);
      }
    }
  }
  return points;
}

function bend(rest: Float32Array, amount: number): Float32Array {
  const out = new Float32Array(rest.length);
  for (let i = 0; i < rest.length; i += 3) {
    const [x, y, z] = [rest[i], rest[i + 1], rest[i + 2]];
    const twist = amount * 1.1 * y;
    const spread = 1 + amount * 0.25 * Math.cos(2 * y);
    out[i] = spread * (x * Math.cos(twist) - z * Math.sin(twist)) + amount * 0.5 * y * y;
    out[i + 1] = y * (1 - 0.25 * amount) + amount * 0.18 * Math.sin(2.5 * x);
    out[i + 2] = spread * (x * Math.sin(twist) + z * Math.cos(twist));
  }
  return out;
}

interface Part {
  readonly shape: BodyShape;
  readonly position: Float32Array;
}

function slice(part: Part, plane: CutPlane): Part[] {
  const state: BodyState = { id: 0, ...part, velocity: new Float32Array(part.position.length) };
  const began = performance.now();
  const result = cutBody(state, plane);
  console.log(`cut ${(performance.now() - began).toFixed(1)} ms, ${result ? result.pieces.length : "no"} pieces`);
  if (!result) return [part];
  return result.pieces.map((piece) => {
    const position = new Float32Array(piece.sourceNode.length * 3);
    piece.sourceNode.forEach((source, node) => {
      position.set(part.position.subarray(source * 3, source * 3 + 3), node * 3);
    });
    return { shape: piece.shape, position };
  });
}

function centre(part: Part): Vector3 {
  const sum = new Vector3();
  for (let i = 0; i < part.position.length; i += 3) sum.add(new Vector3().fromArray(part.position, i));
  return sum.multiplyScalar(3 / part.position.length);
}

function planes(): CutPlane[] {
  const roughness = number("rough", 0);
  const seed = number("seed", 1);
  let state = seed * 7919;
  const random = (): number => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
  const given = query.get("plane")?.split(",").map(Number);
  return Array.from({ length: number("cuts", 0) }, (_, i) => {
    const normal = new Vector3(random() - 0.5, (random() - 0.5) * 0.6, random() - 0.5).normalize();
    const origin = new Vector3((random() - 0.5) * 0.7, 0.3 + random() * 0.4, (random() - 0.5) * 0.7);
    if (i === 0 && given) {
      origin.fromArray(given);
      normal.fromArray(given, 3).normalize();
    }
    return { origin: origin.toArray(), normal: normal.toArray(), roughness, seed: seed + i };
  });
}

const layout: Vec3[] =
  chosen === "all"
    ? ids.map((_, i): Vec3 => (i < 4 ? [(i - 1.5) * 2.5, 0, -1.3] : [(i - 5) * 2.5, 0, 1.5]))
    : [[0, 0, 0]];
(chosen === "all" ? ids : [chosen]).forEach((id, slot) => {
  const began = performance.now();
  const shape = createMould(id, query.has("cell") ? number("cell", 0.17) : undefined);
  console.log(
    `${id}: ${shape.surface.kind.length} vertices, ${shape.lattice.fill.length} cells, ` +
      `volume ${shape.volume.toFixed(3)}, ${(performance.now() - began).toFixed(0)} ms`,
  );
  let parts: Part[] = [{ shape, position: bend(shape.lattice.nodeRest, number("deform", 0)) }];
  const middle = centre(parts[0]);
  for (const plane of planes()) parts = parts.flatMap((part) => slice(part, plane));
  parts.forEach((part, i) => {
    const push = centre(part).sub(middle).multiplyScalar(number("gap", 0));
    const [x, y, z] = layout[slot];
    show(part.shape, part.position, [x + push.x, y + push.y, z + push.z], colours[(query.has("plain") ? slot : i + slot) % colours.length]);
  });
});

const yaw = (number("yaw", 25) * Math.PI) / 180;
const pitch = (number("pitch", 28) * Math.PI) / 180;
const distance = (chosen === "all" ? 13 : 5.2) / number("zoom", 1);
const target = [number("tx", 0), number("ty", 0.5), number("tz", 0)] as const;
camera.position
  .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
  .multiplyScalar(distance)
  .add(new Vector3(...target));
camera.lookAt(...target);
viewer.draw();
