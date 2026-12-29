// Metal, wood, enamel and rubber in the light of the room and of two small lamps. It is the physical material of three.js r188
// (MIT License, see THIRD_PARTY.md) with only the parts that these things need, and the same numbers.
in vec3 vEye;
in vec3 vNormal;
in vec2 vUv;
in vec3 vTint;
in float vHeight;
out vec4 outColor;
uniform vec3 uColour;
#ifndef BLACK
uniform mat4 viewMatrix;
uniform float uMetal;
uniform float uRough;
uniform float uCoat; // a clear varnish
uniform float uCoatRough;
uniform sampler2D uPicture;
uniform sampler2D uScratches;
uniform samplerCube uRoom; // each smaller copy is as a rougher surface mirrors it, see rough.frag.glsl
uniform sampler2D uShare; // see shares.ts
uniform vec3 uLampAt[2];
uniform vec3 uLamp[2];

const float ROUGHEST = 5.0, LEAST_ROUGH = 0.045;

// Schlick's approximation, with 1 at a grazing angle.
vec3 fresnel(vec3 straight, float cosine) {
  float f = exp2((-5.55473 * cosine - 6.98316) * cosine);
  return straight * (1.0 - f) + f;
}

// How much a rough surface throws from a lamp to the eye, after GGX.
vec3 shine(vec3 light, vec3 eye, vec3 n, vec3 straight, float rough) {
  float alpha = max(rough, LEAST_ROUGH);
  alpha *= alpha;
  vec3 between = normalize(light + eye);
  float nl = clamp(dot(n, light), 0.0, 1.0), nv = clamp(dot(n, eye), 0.0, 1.0), nh = clamp(dot(n, between), 0.0, 1.0), vh = clamp(dot(eye, between), 0.0, 1.0);
  float a2 = alpha * alpha;
  float hidden = 0.5 / max(nl * sqrt(a2 + (1.0 - a2) * nv * nv) + nv * sqrt(a2 + (1.0 - a2) * nl * nl), 1e-6);
  float d = nh * nh * (a2 - 1.0) + 1.0;
  return fresnel(straight, vh) * (hidden * (0.3183098861837907 * a2 / (d * d)));
}

vec3 inWorld(vec3 dir) { return normalize((vec4(dir, 0.0) * viewMatrix).xyz); }

// The room as the surface mirrors it.
vec3 mirrored(vec3 eye, vec3 n, float rough) {
  float r2 = rough * rough;
  vec3 dir = normalize(mix(reflect(-eye, n), n, r2 * r2));
  return textureLod(uRoom, inWorld(dir), ROUGHEST * rough * (2.0 - rough)).rgb;
}

// What it throws back at once, and what only after some turns between its bumps.
vec3 thrown(vec2 share, vec3 straight, out vec3 later) {
  vec3 once = straight * share.x + share.y;
  float lost = 1.0 - (share.x + share.y);
  vec3 mean = straight + (1.0 - straight) * 0.047619;
  later = once * mean / (1.0 - lost * mean) * lost;
  return once;
}
#endif

void main() {
  if (vHeight < -0.001) discard; // in the table
#ifdef BLACK
  outColor = vec4(uColour, 1.0);
#else
  vec3 colour = uColour;
#ifdef PICTURE
  colour *= texture(uPicture, vUv).rgb;
#endif
#ifdef TINTED
  colour *= vTint;
#endif
  float rough = uRough;
#ifdef SCRATCHED
  rough *= texture(uScratches, vUv).g;
#endif
  vec3 n = normalize(vNormal);
#ifdef BOTH_SIDES
  n *= gl_FrontFacing ? 1.0 : -1.0;
#endif
  // Where the surface turns within a pixel it looks rougher.
  vec3 turns = max(abs(dFdx(n)), abs(dFdy(n)));
  float bent = max(max(turns.x, turns.y), turns.z);
  rough = min(max(rough, LEAST_ROUGH) + bent, 1.0);

  vec3 eye = normalize(vEye), matt = colour * (1.0 - uMetal), straight = mix(vec3(0.04), colour, uMetal);
  float facing = clamp(dot(n, eye), 0.0, 1.0);
  vec2 share = textureLod(uShare, vec2(rough, facing), 0.0).rg;
  vec3 again = 1.0 + straight * (1.0 / (share.x + share.y) - 1.0);
  vec3 light = vec3(0.0);
#ifdef COATED
  float coatRough = min(max(uCoatRough, LEAST_ROUGH) + bent, 1.0);
  vec3 coat = vec3(0.0);
#endif
  for (int i = 0; i < 2; i++) {
    vec3 way = uLampAt[i] + vEye, to = normalize(way), lamp = uLamp[i] / max(dot(way, way), 0.01);
    vec3 falls = clamp(dot(n, to), 0.0, 1.0) * lamp;
    light += falls * shine(to, eye, n, straight, rough) * again;
    light += falls * (0.3183098861837907 * matt) * (1.0 - fresnel(vec3(0.04), clamp(dot(eye, normalize(to + eye)), 0.0, 1.0)));
#ifdef COATED
    coat += falls * shine(to, eye, n, vec3(0.04), coatRough);
#endif
  }

  vec3 plainLater, metalLater, plain = thrown(share, vec3(0.04), plainLater), metal = thrown(share, colour, metalLater);
  light += textureLod(uRoom, inWorld(n), ROUGHEST).rgb * matt * (1.0 - plain - plainLater);
  light += mirrored(eye, n, rough) * (mix(plain, metal, uMetal) + mix(plainLater, metalLater, uMetal));
#ifdef COATED
  vec2 coatShare = textureLod(uShare, vec2(coatRough, facing), 0.0).rg;
  coat += mirrored(eye, n, coatRough) * (0.04 * coatShare.x + coatShare.y);
  light = light * (1.0 - uCoat * fresnel(vec3(0.04), facing)) + coat * uCoat;
#endif
  outColor = vec4(light, 1.0);
#endif
}
