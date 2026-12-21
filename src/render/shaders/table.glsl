uniform sampler2D uStone;
uniform sampler2D uKeyMap;
uniform sampler2D uAmbientMap;
uniform sampler2D uWetMap;
uniform samplerCube uEnvironment;
uniform samplerCube uSoftEnvironment;
uniform vec3 uRegion;

const vec3 KEY = 0.80 * vec3(1.0, 0.965, 0.905);
const vec3 FILL = 0.25 * vec3(0.96, 1.0, 1.06);
const float TABLE_RADIUS = 9.0;
const float STONE_SIZE = 6.5;
const float WET_HALF = 7.5;

vec2 regionUv(vec2 xz) { return (xz - uRegion.xy) / (2.0 * uRegion.z) + 0.5; }

vec3 keyAt(vec2 xz, float lod) { return textureLod(uKeyMap, regionUv(xz), lod).rgb; }

vec3 ambientAt(vec2 xz) { return texture(uAmbientMap, regionUv(xz)).rgb; }

vec3 stoneAlbedo(vec2 xz, float bias) {
  vec3 fine = texture(uStone, xz / STONE_SIZE, bias).rgb;
  vec3 broad = texture(uStone, xz.yx / (STONE_SIZE * 2.7) + 0.37, bias + 3.0).rgb;
  return fine * (0.60 + 0.2 * broad);
}

// xyz: absorbance left by the juice, w: wetness
vec4 filmAt(vec2 xz, float edge) {
  vec4 film = textureLod(uWetMap, xz / (2.0 * WET_HALF) + 0.5, 1.5);
  film.w = smoothstep(0.32, 0.55, film.w + (edge - 0.5) * 0.22);
  return film;
}

vec3 tableDiffuse(vec2 xz, float bias, float keyLod) {
  vec4 film = filmAt(xz, 0.5);
  vec3 albedo = stoneAlbedo(xz, bias);
  albedo = mix(albedo, pow(albedo, vec3(1.35)) * exp(-0.35 * film.rgb), film.w);
  return albedo * (KEY * keyAt(xz, keyLod) + FILL * ambientAt(xz));
}

// What a ray that leaves the jelly or bounces off it sees when nothing else is in the way.
vec3 surroundings(vec3 origin, vec3 dir, float lod) {
  if (dir.y < -0.0005) {
    vec2 hit = origin.xz - dir.xz * (origin.y / dir.y);
    float inside = 1.0 - smoothstep(TABLE_RADIUS - 0.2, TABLE_RADIUS, length(hit));
    vec3 beyond = textureLod(uEnvironment, dir, max(lod, 4.0)).rgb;
    if (inside > 0.0) return mix(beyond, tableDiffuse(hit, lod, lod * 0.6), inside);
    return beyond;
  }
  return textureLod(uEnvironment, dir, lod).rgb;
}
