// The moist film creeps outward a little and dries at a steady rate. What has run out of a jelly stands on it in a pool,
// which is drawn anew each time. In the film its height counts on from 1.
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uFilm;
uniform float uCreep;
uniform float uDried;
uniform sampler2D uPool;

// The drops of a pool add up to this at its rim, and to full height so much further in.
const float RIM = 0.3, RISE = 0.9;

vec4 filmOnly(vec2 uv) {
  vec4 film = textureLod(uFilm, uv, 0.0);
  return vec4(film.rgb, min(film.w, 1.0));
}

void main() {
  vec2 t = 1.5 / vec2(textureSize(uFilm, 0));
  vec4 film = filmOnly(vUv);
  vec4 around = 0.25 * (
    filmOnly(vUv + vec2(t.x, 0.0)) + filmOnly(vUv - vec2(t.x, 0.0)) +
    filmOnly(vUv + vec2(0.0, t.y)) + filmOnly(vUv - vec2(0.0, t.y)));
  film = mix(film, around, uCreep);
  outColor = film * max(1.0 - uDried / max(film.w, 1e-4), 0.0);
  vec4 pool = textureLod(uPool, vUv, 0.0);
  if (pool.w > RIM) outColor = vec4(max(outColor.rgb, pool.rgb / pool.w), 1.0 + smoothstep(RIM, RIM + RISE, pool.w));
}
