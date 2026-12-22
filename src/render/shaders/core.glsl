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
  vec4 level = LEVEL(core);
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
  vec4 level = LEVEL(core);
  float over = dot(level.xyz, rest) - level.w, climb = dot(level.xyz, dir);
  if (over <= 0.0) return opening; // liquid stands right behind the cut, which shows like a face of it
  float down = climb < -1e-5 ? -over / climb : 1e3, t = 0.0;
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
    opening.normal = normalize(level.xyz * TO_REST(core));
    t = down;
  } else opening.normal = -coreNormal(core, rest + dir * t);
  opening.way = t / speed;
  opening.rest = rest + dir * (t + 0.008);
  return opening;
}
