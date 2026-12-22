// The puddles, from the grid on which they flow. A cubic B-spline over its cells hides them.
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uDepths; // colour times depth, and depth, of some cells
uniform ivec2 uFirst; // which cell its first texel is
uniform float uCells; // across the whole table

vec4 cellAt(ivec2 cell) {
  ivec2 texel = cell - uFirst;
  if (any(lessThan(texel, ivec2(0))) || any(greaterThanEqual(texel, textureSize(uDepths, 0)))) return vec4(0.0);
  return texelFetch(uDepths, texel, 0);
}

vec4 weights(float f) {
  float g = 1.0 - f;
  return vec4(g * g * g, 4.0 - 6.0 * f * f + 3.0 * f * f * f, 4.0 - 6.0 * g * g + 3.0 * g * g * g, f * f * f) / 6.0;
}

void main() {
  vec2 p = vUv * uCells - 0.5, f = fract(p);
  ivec2 first = ivec2(floor(p)) - 1;
  vec4 wx = weights(f.x), wy = weights(f.y);
  outColor = vec4(0.0);
  for (int j = 0; j < 4; j++)
    for (int i = 0; i < 4; i++) outColor += wx[i] * wy[j] * cellAt(first + ivec2(i, j));
}
