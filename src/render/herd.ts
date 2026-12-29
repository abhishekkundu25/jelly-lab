import type { List } from "./gl";
import { jellyShape } from "./jellyShape";

/** The buffers of one jelly. Those of the herd are copies. */
interface Member {
  position: Float32Array;
  normal: Float32Array;
  rest: Float32Array;
  code: Float32Array;
  gap: Float32Array;
  indices: Uint32Array;
}

interface Place {
  member: Member;
  /** Its first vertex and its first index in the herd. */
  vertex: number;
  index: number;
  moved: boolean;
  gapChanged: boolean;
}

const floats = (count: number) => new Float32Array(count);

/** Buffers are made this much larger than needed, so that a few cuts fit without new ones. */
const SPARE = 1.5;

/**
 * All jellies in one mesh. A frame draws the jelly a dozen times, and each draw call and each buffer costs the page
 * time, whatever its size.
 */
export class Herd {
  readonly jelly = jellyShape(floats(0), floats(0), floats(0), floats(0), floats(0), new Uint32Array());
  private readonly places = new Map<number, Place>();

  /** Later members are drawn later. */
  add(id: number, member: Member): void {
    this.remove(id);
    this.places.set(id, { member, vertex: -1, index: -1, moved: true, gapChanged: true });
  }

  remove(id: number): void {
    this.places.delete(id);
  }

  /** The place or the normals of its vertices have changed. */
  move(id: number): void {
    this.places.get(id)!.moved = true;
  }

  changeGap(id: number): void {
    this.places.get(id)!.gapChanged = true;
  }

  /** Copies what has changed. Call it before the mesh is drawn. */
  update(): void {
    this.arrange();
    const { position, normal, gap } = this.jelly;
    for (const place of this.places.values()) {
      const { member, vertex } = place;
      if (place.moved) {
        write(position, member.position, 3 * vertex);
        write(normal, member.normal, 3 * vertex);
      }
      if (place.gapChanged) write(gap, member.gap, vertex);
      place.moved = place.gapChanged = false;
    }
  }

  /** Closes the gaps of members that have gone, and gives the new ones a place at the end. */
  private arrange(): void {
    let vertices = 0, indices = 0;
    for (const { member } of this.places.values()) vertices += member.code.length, indices += member.indices.length;
    const { shape, position, normal, gap, rest, code, index: corners } = this.jelly;
    if (vertices > code.array.length || indices > corners.array.length) {
      for (const list of [position, normal, gap, rest, code]) list.array = floats(list.size * Math.ceil(vertices * SPARE));
      corners.array = new Uint32Array(Math.ceil(indices * SPARE));
      for (const place of this.places.values()) place.vertex = -1;
    }
    shape.count = indices;

    let vertex = 0, index = 0;
    for (const place of this.places.values()) {
      const { member } = place;
      if (place.vertex !== vertex || place.index !== index) {
        Object.assign(place, { vertex, index, moved: true, gapChanged: true });
        write(rest, member.rest, 3 * vertex);
        write(code, member.code, vertex);
        const all = corners.array;
        for (let i = 0; i < member.indices.length; i++) all[index + i] = member.indices[i]! + vertex;
        corners.change(index, member.indices.length);
      }
      vertex += member.code.length;
      index += member.indices.length;
    }
  }
}

function write(list: List, from: Float32Array, at: number): void {
  list.array.set(from, at);
  list.change(at, from.length);
}
