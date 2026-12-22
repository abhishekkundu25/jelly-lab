import * as THREE from "three";
import { breaks, type Bead } from "../liquid";
import { jellyGeometry } from "./jellyGeometry";

/** Vertices around a thread, rings of a drop, and rings in all. */
const AROUND = 10, DROP_RINGS = 7, MOST_RINGS = 900;
/** Surface kind that only the shaders know. See DROP in jelly.frag.glsl. */
const DROP = 3;

interface Ring {
  readonly at: THREE.Vector3;
  /** Half its width and half its thickness. */
  readonly wide: number;
  readonly thick: number;
  readonly side: THREE.Vector3;
}

/** Threads and drops of liquid on their way down, as one mesh that is shaded like any other jelly. */
export class Flow {
  readonly mesh: THREE.Mesh;
  readonly bounds = new THREE.Box3();
  private readonly position = new Float32Array(3 * AROUND * MOST_RINGS);
  private readonly normal = new Float32Array(3 * AROUND * MOST_RINGS);
  private readonly rest = new Float32Array(3 * AROUND * MOST_RINGS);
  private readonly code = new Float32Array(AROUND * MOST_RINGS);
  private readonly indices = new Uint32Array(6 * AROUND * MOST_RINGS);
  private rings = 0;
  private count = 0;

  /** `media` gives the number among the MEDIA for each liquid. */
  constructor(private readonly media: readonly number[]) {
    this.mesh = new THREE.Mesh(jellyGeometry(this.position, this.normal, this.rest, this.code, new Float32Array(AROUND * MOST_RINGS).fill(1), this.indices));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Returns whether there is or was anything to see. */
  show(beads: readonly Bead[]): boolean {
    const before = this.mesh.visible;
    this.rings = this.count = 0;
    this.bounds.makeEmpty();
    const threads = new Map<number, Bead[]>();
    for (const bead of beads) {
      if (bead.thread === 0) this.drop(bead);
      else if (threads.has(bead.thread)) threads.get(bead.thread)!.push(bead);
      else threads.set(bead.thread, [bead]);
    }
    for (const thread of threads.values()) this.thread(thread);
    this.mesh.visible = this.count > 0;
    if (!this.mesh.visible) return before;
    const { geometry } = this.mesh;
    geometry.setDrawRange(0, this.count);
    for (const name of ["position", "normal", "rest", "code"]) {
      const attribute = geometry.attributes[name] as THREE.BufferAttribute;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.rings * AROUND * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    geometry.index!.clearUpdateRanges();
    geometry.index!.addUpdateRange(0, this.count);
    geometry.index!.needsUpdate = true;
    return true;
  }

  private drop({ x, y, z, vx, vy, vz, volume, kind }: Bead): void {
    const radius = Math.cbrt(0.239 * volume), way = new THREE.Vector3(vx, vy, vz), speed = way.length();
    if (radius < 1e-3) return;
    if (speed < 1e-3) way.set(0, 1, 0);
    else way.divideScalar(speed);
    const long = 1 + Math.min(0.09 * speed, 0.8), slim = 1 / Math.sqrt(long), side = sideTo(way, new THREE.Vector3(way.z, 0, -way.x));
    this.lathe(Array.from({ length: DROP_RINGS }, (_, i) => {
      const angle = Math.PI * (0.04 + (0.92 * i) / (DROP_RINGS - 1)), r = radius * slim * Math.sin(angle);
      return { at: new THREE.Vector3(x, y, z).addScaledVector(way, -radius * long * Math.cos(angle)), wide: r, thick: r, side };
    }), kind);
  }

  /** Draws a thread in the parts into which it breaks where it is too thin. */
  private thread(beads: readonly Bead[]): void {
    if (beads.length < 2) return beads.forEach((bead) => !bead.landed && this.drop(bead));
    const places = beads.map(({ x, y, z }) => new THREE.Vector3(x, y, z));
    /** What a stretch between two beads holds, by its length, gives how thick it is. */
    const radii = beads.map(({ volume, landed }, i) => {
      const long = (i > 0 ? places[i]!.distanceTo(places[i - 1]!) : 0) + (i < beads.length - 1 ? places[i]!.distanceTo(places[i + 1]!) : 0);
      const share = landed ? beads[i + 1]?.volume ?? 0 : volume;
      return Math.min(Math.sqrt(share / (Math.PI * Math.max(0.5 * long * (i > 0 && i < beads.length - 1 ? 1 : 2), 1e-3))), 1.4 * Math.cbrt(0.239 * Math.max(share, 1e-9)));
    });
    let run: Ring[] = [];
    const close = (end: number) => {
      if (run.length > 1) this.lathe(rounded(run), beads[0]!.kind);
      else if (run.length === 1 && !beads[end]!.landed) this.drop(beads[end]!);
      run = [];
    };
    for (let i = 0; i < beads.length; i++) {
      const near = (k: number) => radii[Math.min(radii.length - 1, Math.max(0, i + k))]!;
      const radius = (6 * near(0) + 4 * (near(-1) + near(1)) + near(-2) + near(2)) / 16;
      const { wide, sideX, sideZ, landed } = beads[i]!, broad = Math.sqrt(wide) * (landed ? 1.5 : 1);
      if (breaks(radius) || (i > 0 && places[i]!.distanceTo(places[i - 1]!) > 0.6)) {
        close(i - 1);
        if (breaks(radius)) continue;
      }
      run.push({ at: places[i]!, wide: radius * broad, thick: radius / Math.sqrt(wide), side: new THREE.Vector3(sideX, 0, sideZ) });
    }
    close(beads.length - 1);
  }

  /** Adds a skin around rings, closed at both ends. */
  private lathe(rings: readonly Ring[], kind: number): void {
    if (this.rings + rings.length > MOST_RINGS) return;
    const first = this.rings * AROUND, code = 1 + DROP + 4 * this.media[kind]!, up = new THREE.Vector3(), side = new THREE.Vector3(), thin = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3();
    rings.forEach(({ at, wide, thick, side: wanted }, i) => {
      const a = rings[Math.max(0, i - 1)]!, b = rings[Math.min(rings.length - 1, i + 1)]!;
      up.copy(b.at).sub(a.at);
      const long = Math.max(up.length(), 1e-6), taper = (b.wide + b.thick - a.wide - a.thick) / 2 / long;
      up.divideScalar(long);
      side.copy(sideTo(up, wanted));
      thin.crossVectors(up, side);
      for (let k = 0; k < AROUND; k++) {
        const angle = (2 * Math.PI * k) / AROUND, c = Math.cos(angle), s = Math.sin(angle), v = 3 * (first + i * AROUND + k);
        p.copy(at).addScaledVector(side, wide * c).addScaledVector(thin, thick * s);
        p.y = Math.max(p.y, 0.002);
        n.set(0, 0, 0).addScaledVector(side, c / Math.max(wide, 1e-4)).addScaledVector(thin, s / Math.max(thick, 1e-4)).normalize().addScaledVector(up, -taper).normalize();
        p.toArray(this.position, v);
        n.toArray(this.normal, v);
        p.toArray(this.rest, v);
        this.code[v / 3] = code;
      }
      this.bounds.expandByPoint(p.copy(at).addScalar(wide)).expandByPoint(p.copy(at).subScalar(wide));
      if (i === 0) return;
      for (let k = 0; k < AROUND; k++) {
        const next = (k + 1) % AROUND, low = first + (i - 1) * AROUND, high = low + AROUND;
        this.face(low + k, low + next, high + next);
        this.face(low + k, high + next, high + k);
      }
    });
    const last = first + (rings.length - 1) * AROUND;
    for (let k = 1; k < AROUND - 1; k++) {
      this.face(first, first + k + 1, first + k);
      this.face(last, last + k, last + k + 1);
    }
    this.rings += rings.length;
  }

  private face(a: number, b: number, c: number): void {
    this.indices[this.count++] = a;
    this.indices[this.count++] = b;
    this.indices[this.count++] = c;
  }
}

/** A direction across `along`, as near as possible to the one that is wanted. */
function sideTo(along: THREE.Vector3, wanted: THREE.Vector3): THREE.Vector3 {
  const side = wanted.clone().addScaledVector(along, -wanted.dot(along));
  if (side.lengthSq() < 1e-6) side.set(1, 0, 0).addScaledVector(along, -along.x);
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
  return side.normalize();
}

/** Rounds both ends off, and puts a ring between each two along a smooth curve. */
function rounded(rings: readonly Ring[]): Ring[] {
  const smooth: Ring[] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    const [a, b, c, d] = [rings[Math.max(0, i - 1)]!, rings[i]!, rings[i + 1]!, rings[Math.min(rings.length - 1, i + 2)]!];
    smooth.push(b, {
      at: b.at.clone().add(c.at).multiplyScalar(0.5625).addScaledVector(a.at, -0.0625).addScaledVector(d.at, -0.0625),
      wide: (b.wide + c.wide) / 2, thick: (b.thick + c.thick) / 2, side: b.side,
    });
  }
  smooth.push(rings.at(-1)!);
  const cap = (end: Ring, inner: Ring): Ring[] => {
    const out = end.at.clone().sub(inner.at).normalize();
    return [0.95, 0.65].map((far) => {
      const slim = Math.sqrt(1 - far ** 2);
      return { at: end.at.clone().addScaledVector(out, far * Math.sqrt(end.thick * end.wide)), wide: end.wide * slim, thick: end.thick * slim, side: end.side };
    });
  };
  return [...cap(smooth[0]!, smooth[1]!), ...smooth, ...cap(smooth.at(-1)!, smooth.at(-2)!).reverse()];
}
