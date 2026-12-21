precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uDepth;
uniform sampler2D uNear;
uniform sampler2D uFar;
uniform vec3 uLight;
uniform vec3 uRegion;
uniform int uGrid;
uniform int uSoftGrid;
uniform float uMapSize;
out vec3 vEnergy;
flat out float vRadius;

const float IOR = 1.36;
const float SCATTERED = 0.45;

vec2 toUv(vec3 p) {
  vec2 ground = p.xz - uLight.xz / uLight.y * p.y;
  return (ground - uRegion.xy) / (2.0 * uRegion.z) + 0.5;
}

vec2 jitter(vec2 cell) {
  vec3 q = fract(vec3(cell.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}

void place(vec2 landing, float radius, vec3 energy, int grid) {
  float texel = 2.0 * uRegion.z / uMapSize;
  vRadius = clamp(radius / texel, 2.4, 30.0);
  gl_PointSize = 2.0 * ceil(vRadius);
  gl_Position = vec4((landing - uRegion.xy) / uRegion.z, 0.0, 1.0);
  float cells = uMapSize / float(grid);
  vEnergy = energy * cells * cells * 3.0 / (3.14159265 * vRadius * vRadius);
}

void main() {
  gl_Position = vec4(3.0, 3.0, 0.0, 1.0);
  gl_PointSize = 1.0;
  vRadius = 1.0;
  vEnergy = vec3(0.0);
  // The first photons refract sharply. The rest stand for light the jelly scatters on the way.
  bool scattered = gl_VertexID >= uGrid * uGrid;
  int grid = scattered ? uSoftGrid : uGrid;
  int index = scattered ? gl_VertexID - uGrid * uGrid : gl_VertexID;
  vec2 cell = vec2(index % grid, index / grid);
  vec2 uv = (cell + jitter(cell)) / float(grid);
  vec4 depth = texture(uDepth, uv);
  if (depth.w < 0.5) return;
  vec4 near = texture(uNear, uv);
  if (near.w <= 0.0) return;

  vec2 ground = uRegion.xy + (uv - 0.5) * 2.0 * uRegion.z;
  vec3 entry = vec3(ground.x, 0.0, ground.y) + vec3(uLight.x / uLight.y, 1.0, uLight.z / uLight.y) * near.w;
  vec3 n = normalize(near.xyz);
  float facing = max(-dot(uLight, n), 0.0);
  vec3 passed = exp(-max(depth.rgb, 0.0));
  float skim = smoothstep(0.0, 0.12, facing);
  float fresnel = 0.023 + 0.977 * pow(1.0 - facing, 5.0);

  if (scattered) {
    float height = max(texture(uFar, uv).w, 0.0);
    vec2 lean = vec2(0.0);
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 2.399963;
      vec2 o = vec2(cos(a), sin(a)) * sqrt((float(i) + 0.5) / 12.0) * 0.4 / (2.0 * uRegion.z);
      lean += texture(uNear, uv + o).xz / 12.0;
    }
    vec2 gathered = ground - lean * 0.42 * max(near.w - height, 0.0);
    place(gathered, 0.1 + 0.24 * min(near.w * 0.5 + height, 1.2), 0.95 * pow(passed, vec3(0.33)) * smoothstep(0.0, 0.62, facing), grid);
    return;
  }

  vec3 inside = refract(uLight, n, 1.0 / IOR);
  if (inside == vec3(0.0)) return;

  vec3 exitPoint = entry;
  vec4 far = texture(uFar, uv);
  for (int i = 0; i < 4; i++) {
    exitPoint = entry + inside * max(entry.y - max(far.w, 0.0), 0.0) / max(-inside.y, 0.15);
    far = texture(uFar, toUv(exitPoint));
    if (far.w > entry.y || far.xyz == vec3(0.0)) break;
  }

  vec2 landing = exitPoint.xz;
  float flight = 0.0;
  if (exitPoint.y > 0.02) {
    vec3 exitNormal = dot(far.xyz, far.xyz) > 0.1 ? normalize(far.xyz) : -n;
    vec3 leaving = refract(inside, -exitNormal, IOR);
    if (leaving == vec3(0.0)) {
      leaving = reflect(inside, exitNormal);
      passed *= pow(passed, vec3(0.4));
    }
    if (leaving.y > -0.12) return;
    flight = -exitPoint.y / leaving.y;
    landing += leaving.xz * flight;
  }

  vec3 energy = (1.0 - SCATTERED) * passed * (1.0 - fresnel) * skim;
  if (max(energy.r, max(energy.g, energy.b)) < 0.003) return;
  place(landing, 0.014 + flight * 0.045, energy, grid);
}
