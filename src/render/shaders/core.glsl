// The pocket of liquid in a jelly that nothing has cut, see geometry/core.ts. It is a formula in the space of the jelly
// at rest, so it costs no triangles and moves with whatever the jelly does.
const float MELT = 0.1;

float coreAt(int core, vec3 rest) {
  float d = 1e3;
  int form = FORM(core);
  for (int i = 0; i < BLOBS; i++) {
    vec3 radii = uForms[2 * form + 1][i].xyz;
    if (radii.x == 0.0) break;
    vec4 at = uForms[2 * form][i];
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

// How much of each corner of a grid in an open pocket is liquid, four corners in a word. See liquid/inside.ts.
layout(std140) uniform Shares {
  uvec4 uShares[1024];
};
#define NEVER 1e3
// From the share of liquid to the distance from its surface, for the kernel in liquid/inside.ts.
const float KERNEL_DEPTH = 0.138;

float cornerAt(int i) { return float((uShares[i >> 4][(i >> 2) & 3] >> uint((i & 3) << 3)) & 255u); }

// Direct3D copies a function to each place that calls it, and compiling every copy takes long. Whatever is needed for several
// points is therefore called in a loop, from one place.

// Above 0 in air, below in liquid. Near the surface it is the distance from there.
float airAt(int core, vec3 rest) {
  mat4 air = AIR(core);
  if (air[0].w < 0.0) {
    vec4 level = LEVEL(core);
    return dot(level.xyz, rest) - level.w - dot(air[0].xyz, rest * rest) - 2.0 * dot(air[1].xyz, rest * rest.yzx);
  }
  ivec3 size = ivec3(air[2].w, air[3].xy);
  vec3 p = clamp(rest * air[1].w + air[2].xyz, vec3(0.0), vec3(size) - 1.001), f = fract(p);
  ivec3 at = ivec3(p);
  int first = int(air[0].w) + at.x + size.x * (at.y + size.y * at.z);
  float share = 0.0;
  for (int i = 0; i < 8; i++) {
    ivec3 corner = ivec3(i & 1, (i >> 1) & 1, i >> 2);
    vec3 part = mix(1.0 - f, f, vec3(corner));
    share += part.x * part.y * part.z * cornerAt(first + corner.x + size.x * (corner.y + size.y * corner.z));
  }
  return KERNEL_DEPTH * (0.5 - share / 255.0);
}

// One of four corners of a cube that are equally far from each other.
vec3 tipOf(int i) { return vec3(i == 0 || i == 3 ? 1.0 : -1.0, i == 2 || i == 3 ? 1.0 : -1.0, i == 1 || i == 3 ? 1.0 : -1.0); }

// Out of the liquid, in the world.
vec3 airNormal(int core, vec3 rest) {
  mat4 air = AIR(core);
  vec3 g = vec3(1e-6);
  if (air[0].w < 0.0) g = LEVEL(core).xyz - 2.0 * (air[0].xyz * rest + air[1].xyz * rest.yzx + air[1].zxy * rest.zxy);
  else for (int i = 0; i < 4; i++) {
    vec3 e = 0.9 / air[1].w * tipOf(i);
    g += e * airAt(core, rest + e);
  }
  return normalize(g * TO_REST(core));
}

// The first two places where a ray crosses the surface of the liquid, as distances from `a`, where it is `over` above it.
vec2 crossings(int core, vec3 a, vec3 dir, float room, float over) {
  mat4 air = AIR(core);
  if (air[0].w < 0.0) {
    float climb = dot(LEVEL(core).xyz - 2.0 * (air[0].xyz * a + air[1].xyz * a.yzx + air[1].zxy * a.zxy), dir);
    float bend = dot(air[0].xyz, dir * dir) + 2.0 * dot(air[1].xyz, dir * dir.yzx), both = climb * climb + 4.0 * bend * over;
    if (both <= 0.0) return vec2(NEVER);
    float root = sqrt(both), side = over > 0.0 ? 1.0 : -1.0, steep = root - side * climb;
    float again = side * bend < -1e-5 ? 0.5 * (climb - side * root) / bend : NEVER;
    return vec2(steep > 1e-5 ? 2.0 * abs(over) / steep : NEVER, again > 0.0 ? again : NEVER);
  }
  vec2 found = vec2(NEVER);
  float low = 0.0, before = over, high = 0.0, here = 0.0, middle = 0.0;
  // Twelve steps, and after one that has crossed the surface another look where a straight line between its ends would.
  bool closer = false;
  int i = 1;
  for (int n = 0; n < 14 && i <= 12; n++) {
    float t = closer ? middle : room * float(i) / 12.0, value = airAt(core, a + dir * t);
    if (closer) {
      float place = value > 0.0 == before > 0.0 ? mix(middle, high, value / (value - here)) : mix(low, middle, before / (before - value));
      if (found.x != NEVER) return vec2(found.x, place);
      found.x = place;
    } else {
      high = t;
      here = value;
      middle = mix(low, high, before / (before - here));
    }
    closer = !closer && here > 0.0 != before > 0.0;
    if (closer) continue;
    before = here;
    low = high;
    i++;
  }
  return found;
}

// Where a ray is in the pocket, as distances along it, and where it goes from air to liquid or back.
struct Pocket {
  bool met;
  float enter;
  float leave;
  float first;
  float second;
  float over; // how far above the liquid it enters, below zero in it
};

// Whether there is liquid where it leaves.
bool wetAtLast(Pocket pocket) {
  bool turned = pocket.first < pocket.leave && pocket.second >= pocket.leave;
  return pocket.over > 0.0 == turned;
}

Pocket meetCore(int core, vec3 a, vec3 b, float len) {
  Pocket none = Pocket(false, 0.0, 0.0, 0.0, 0.0, 0.0);
  float reach = length(b - a);
  if (reach < 1e-3) return none;
  vec3 dir = (b - a) / reach;
  // Most rays through a small piece do not even come near.
  vec4 ball = BALL(FORM(core));
  vec3 off = a - ball.xyz;
  float along = dot(off, dir), inside = along * along - dot(off, off) + ball.w * ball.w;
  if (inside <= 0.0) return none;
  float t = max(-along - sqrt(inside), 0.0), gone = min(sqrt(inside) - along, reach), d = 1.0;
  for (int i = 0; i < 16 && t < gone; i++) {
    d = coreAt(core, a + dir * t);
    if (d < 0.002) break;
    t += max(0.95 * d, 0.006);
  }
  if (t >= gone || d > 0.02) return none;
  float enter = t;
  t += 0.02;
  for (int i = 0; i < 14 && t < reach; i++) {
    d = coreAt(core, a + dir * t);
    if (d > -0.002) break;
    t += max(-0.95 * d, 0.006);
  }
  float leave = min(t, reach);
  float over = airAt(core, a + dir * enter);
  vec2 cross2 = min(enter + crossings(core, a + dir * enter, dir, leave - enter, over), leave);
  float scale = len / reach;
  return Pocket(true, enter * scale, leave * scale, cross2.x * scale, cross2.y * scale, over);
}

// Outward, in the world.
vec3 coreNormal(int core, vec3 rest) {
  vec3 g = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 e = 0.01 * tipOf(i);
    g += e * coreAt(core, rest + e);
  }
  return normalize(g * TO_REST(core));
}

// What shows through the open side of a pocket: its wall or the liquid.
struct Opening {
  bool met;
  bool through; // the ray leaves on the other side without meeting anything
  float way; // from the cut on, in the world
  vec3 rest;
  vec3 normal; // towards the eye
};

// `along` is the way of the ray at rest for one unit in the world, `room` how far the piece reaches.
Opening lookInto(int core, vec3 rest, vec3 along, float room) {
  Opening opening = Opening(false, false, 0.0, rest, vec3(0.0));
  if (coreAt(core, rest) > -0.004) return opening;
  float speed = length(along), reach = room * speed;
  vec3 dir = along / speed;
  float over = airAt(core, rest);
  if (over <= 0.0) return opening; // liquid stands right behind the cut, which shows like a face of it
  float down = crossings(core, rest, dir, min(reach, 2.5), over).x, t = 0.0;
  for (int i = 0; i < 24 && t < reach && t < down; i++) {
    float d = coreAt(core, rest + dir * t);
    if (d > -0.002) break;
    t += max(-0.95 * d, 0.006);
  }
  opening.met = true;
  if (min(t, down) > reach) {
    opening.through = true;
    return opening;
  }
  if (down < t) {
    opening.normal = airNormal(core, rest + dir * down);
    t = down;
  } else opening.normal = -coreNormal(core, rest + dir * t);
  opening.way = t / speed;
  opening.rest = rest + dir * (t + 0.008);
  return opening;
}
