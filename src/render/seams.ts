import { SurfaceKind } from "../core/types";
import type { BodyShape, DeformedSurface } from "../core/types";

const REST_TOLERANCE = 0.035;
const CELL = REST_TOLERANCE * 2;
const OPEN = 1;

interface Face {
  shape: BodyShape;
  surface: DeformedSurface;
  /** Vertices on cut or torn faces. */
  vertices: number[];
  cells: Map<number, number[]>;
  partner: (Face | null)[];
  partnerVertex: Int32Array;
  partnerRestDistance: Float32Array;
  gap: Float32Array;
}

const cellKey = (x: number, y: number, z: number) => ((x + 512) * 1024 + (y + 512)) * 1024 + (z + 512);

/**
 * Finds the vertices that faced each other before a cut and measures how far apart they are now.
 * The shaders drop faces whose gap is closed, so two joined pieces look like one.
 */
export class Seams {
  private readonly faces = new Map<number, Face>();

  /** Returns the per-vertex gap array, kept up to date by `update`. */
  add(id: number, shape: BodyShape, surface: DeformedSurface): Float32Array {
    const { kind, rest } = shape.surface;
    const gap = new Float32Array(kind.length).fill(OPEN);
    const vertices: number[] = [];
    const cells = new Map<number, number[]>();
    for (let v = 0; v < kind.length; v++) {
      if (kind[v] === SurfaceKind.Skin) continue;
      const key = cellKey(
        Math.floor(rest[3 * v]! / CELL), Math.floor(rest[3 * v + 1]! / CELL), Math.floor(rest[3 * v + 2]! / CELL));
      const cell = cells.get(key);
      if (cell) cell.push(vertices.length);
      else cells.set(key, [vertices.length]);
      vertices.push(v);
    }
    const face: Face = {
      shape, surface, vertices, cells, gap,
      partner: new Array<Face | null>(vertices.length).fill(null),
      partnerVertex: new Int32Array(vertices.length),
      partnerRestDistance: new Float32Array(vertices.length),
    };
    if (vertices.length > 0) {
      for (const other of this.faces.values()) {
        match(face, other);
        match(other, face);
      }
      this.faces.set(id, face);
    }
    return gap;
  }

  remove(id: number): void {
    const gone = this.faces.get(id);
    if (!gone) return;
    this.faces.delete(id);
    for (const face of this.faces.values()) {
      for (let i = 0; i < face.partner.length; i++) {
        if (face.partner[i] !== gone) continue;
        face.partner[i] = null;
        face.gap[face.vertices[i]!] = OPEN;
      }
    }
  }

  update(): void {
    for (const face of this.faces.values()) {
      const { vertices, partner, partnerVertex, partnerRestDistance, gap } = face;
      const { position, normal } = face.surface;
      for (let i = 0; i < vertices.length; i++) {
        const other = partner[i];
        if (!other) continue;
        const v = 3 * vertices[i]!;
        const w = 3 * partnerVertex[i]!;
        const q = other.surface.position;
        const dx = q[w]! - position[v]!;
        const dy = q[w + 1]! - position[v + 1]!;
        const dz = q[w + 2]! - position[v + 2]!;
        const across = Math.abs(dx * normal[v]! + dy * normal[v + 1]! + dz * normal[v + 2]!);
        const total = Math.sqrt(dx * dx + dy * dy + dz * dz);
        gap[vertices[i]!] = Math.min(OPEN, Math.max(across, total - 1.4 * partnerRestDistance[i]!));
      }
    }
  }
}

function match(face: Face, other: Face): void {
  const { rest, restNormal } = face.shape.surface;
  const { rest: otherRest, restNormal: otherNormal } = other.shape.surface;
  const p = face.surface.position;
  const q = other.surface.position;
  for (let i = 0; i < face.vertices.length; i++) {
    const v = 3 * face.vertices[i]!;
    const x = rest[v]!, y = rest[v + 1]!, z = rest[v + 2]!;
    const cx = Math.round(x / CELL), cy = Math.round(y / CELL), cz = Math.round(z / CELL);
    let best = Infinity;
    if (face.partner[i]) {
      const w = 3 * face.partnerVertex[i]!;
      const known = face.partner[i]!.surface.position;
      best = face.partnerRestDistance[i]! + Math.hypot(known[w]! - p[v]!, known[w + 1]! - p[v + 1]!, known[w + 2]! - p[v + 2]!);
    }
    for (let corner = 0; corner < 8; corner++) {
      const cell = other.cells.get(cellKey(cx - (corner & 1), cy - ((corner >> 1) & 1), cz - (corner >> 2)));
      if (!cell) continue;
      for (const j of cell) {
        const w = 3 * other.vertices[j]!;
        const facing = restNormal[v]! * otherNormal[w]! + restNormal[v + 1]! * otherNormal[w + 1]! + restNormal[v + 2]! * otherNormal[w + 2]!;
        if (facing > -0.5) continue;
        const restDistance = Math.hypot(otherRest[w]! - x, otherRest[w + 1]! - y, otherRest[w + 2]! - z);
        if (restDistance > REST_TOLERANCE) continue;
        const score = restDistance + Math.hypot(q[w]! - p[v]!, q[w + 1]! - p[v + 1]!, q[w + 2]! - p[v + 2]!);
        if (score >= best) continue;
        best = score;
        face.partner[i] = other;
        face.partnerVertex[i] = other.vertices[j]!;
        face.partnerRestDistance[i] = restDistance;
      }
    }
  }
}
