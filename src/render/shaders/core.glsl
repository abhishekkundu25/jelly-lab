// The pocket of liquid in a jelly that nothing has cut, see geometry/core.ts. It is a formula in the space of the jelly
// at rest, so it costs no triangles and moves with whatever the jelly does.
#define BLOBS 3
const float MELT = 0.1;
uniform vec4 uBlobAt[CORES * BLOBS]; // w: radius of a ring around the vertical
uniform vec3 uBlobRadii[CORES * BLOBS]; // zero where there is no blob
uniform mat3 uToRest[CORES]; // turns directions in the world into those at rest
uniform vec4 uLevel[CORES]; // the liquid is where dot(xyz, rest) < w
uniform int uLiquid[CORES];

float coreAt(int core, vec3 rest) {
  float d = 1e3;
  for (int i = core * BLOBS; i < (core + 1) * BLOBS; i++) {
    vec3 radii = uBlobRadii[i];
    if (radii.x == 0.0) break;
    vec4 at = uBlobAt[i];
    vec3 p = rest - at.xyz;
    if (at.w > 0.0) p = vec3(length(p.xz) - at.w, p.y, 0.0);
    p /= radii;
    vec3 q = p / radii;
    float k = sqrt(dot(p, p) + 1e-6);
    float one = k * (k - 1.0) / sqrt(dot(q, q) + 1e-6);
    float h = max(MELT - abs(d - one), 0.0) / MELT;
    d = min(d, one) - h * h * MELT * 0.25;
  }
  return d;
}

// Where a ray is in the pocket, as distances along it. Between `from` and `to` it is in the liquid, else in air.
struct Pocket {
  bool met;
  float enter;
  float leave;
  float from;
  float to;
  float over; // how far above the liquid it enters, below zero in it
};

Pocket meetCore(int core, vec3 a, vec3 b, float len) {
  Pocket none = Pocket(false, 0.0, 0.0, 0.0, 0.0, 0.0);
  float reach = length(b - a);
  if (reach < 1e-3) return none;
  vec3 dir = (b - a) / reach;
  float t = 0.0, d = 1.0;
  for (int i = 0; i < 16 && t < reach; i++) {
    d = coreAt(core, a + dir * t);
    if (d < 0.002) break;
    t += max(0.95 * d, 0.006);
  }
  if (t >= reach || d > 0.02) return none;
  float enter = t;
  t += 0.02;
  for (int i = 0; i < 14 && t < reach; i++) {
    d = coreAt(core, a + dir * t);
    if (d > -0.002) break;
    t += max(-0.95 * d, 0.006);
  }
  float leave = min(t, reach);
  vec4 level = uLevel[core];
  float over = dot(level.xyz, a + dir * enter) - level.w, climb = dot(level.xyz, dir);
  float meets = abs(climb) > 1e-5 ? enter - over / climb : 1e3;
  float from = over > 0.0 && meets < enter ? leave : over > 0.0 ? min(meets, leave) : enter;
  float to = over > 0.0 || meets < enter ? leave : min(meets, leave);
  float scale = len / reach;
  return Pocket(true, enter * scale, leave * scale, from * scale, to * scale, over);
}

// Outward, in the world.
vec3 coreNormal(int core, vec3 rest) {
  const vec2 e = vec2(0.01, -0.01);
  vec3 g = e.xyy * coreAt(core, rest + e.xyy) + e.yyx * coreAt(core, rest + e.yyx) + e.yxy * coreAt(core, rest + e.yxy) + e.xxx * coreAt(core, rest + e.xxx);
  return normalize(g * uToRest[core]);
}
