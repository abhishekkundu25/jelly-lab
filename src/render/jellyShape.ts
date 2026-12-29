import { List, Shape } from "./gl";

/** `code` is what codeOf in the shaders makes. */
export function jellyShape(
  position: Float32Array, normal: Float32Array, rest: Float32Array, code: Float32Array, gap: Float32Array, indices: Uint32Array,
) {
  const lists = { position: new List(position, 3), normal: new List(normal, 3), gap: new List(gap, 1), rest: new List(rest, 3, true), code: new List(code, 1, true) };
  const index = new List(indices, 1, true);
  return { shape: new Shape(indices.length, lists, index), ...lists, index };
}
