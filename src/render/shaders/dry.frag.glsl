// The moist film creeps outward a little and dries at a steady rate.
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uFilm;
uniform float uCreep;
uniform float uDried;

void main() {
  vec2 t = 1.5 / vec2(textureSize(uFilm, 0));
  vec4 film = textureLod(uFilm, vUv, 0.0);
  vec4 around = 0.25 * (
    textureLod(uFilm, vUv + vec2(t.x, 0.0), 0.0) + textureLod(uFilm, vUv - vec2(t.x, 0.0), 0.0) +
    textureLod(uFilm, vUv + vec2(0.0, t.y), 0.0) + textureLod(uFilm, vUv - vec2(0.0, t.y), 0.0));
  film = mix(film, around, uCreep);
  outColor = film * max(1.0 - uDried / max(film.w, 1e-4), 0.0);
}
