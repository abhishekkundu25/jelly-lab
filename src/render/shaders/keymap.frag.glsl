// Photons that crossed jelly plus the soft-edged direct light around it.
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uDepth;
uniform sampler2D uFar;
uniform sampler2D uPhotons;
uniform vec3 uRegion;

const float TOOL_DEPTH = 10.0;
const int SEARCH = 12;
const int COUNT = 36;

float blurPhotons(vec2 uv, out vec3 sum) {
  vec2 t = 1.0 / vec2(textureSize(uPhotons, 0));
  sum = vec3(0.0);
  float total = 0.0;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
      float w = float((2 - abs(x)) * (2 - abs(y)));
      sum += w * texture(uPhotons, uv + vec2(x, y) * t).rgb;
      total += w;
    }
  sum /= total;
  return total;
}

void main() {
  float scale = 1.0 / (2.0 * uRegion.z);
  float height = 0.0, weight = 0.0;
  for (int i = 0; i < SEARCH; i++) {
    float r = sqrt((float(i) + 0.5) / float(SEARCH)) * 0.3 * scale;
    float a = float(i) * 2.399963;
    vec2 q = vUv + vec2(cos(a), sin(a)) * r;
    float covered = step(0.5, texture(uDepth, q).w);
    height += covered * max(texture(uFar, q).w, 0.0);
    weight += covered;
  }
  height = weight > 0.0 ? height / weight : 0.0;
  float radius = (0.012 + min(height, 2.6) * 0.1) * scale;
  float blocked = 0.0;
  // A different turn for every texel hides the steps of a wide blur.
  float turn = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < COUNT; i++) {
    float r = sqrt((float(i) + 0.5) / float(COUNT)) * radius;
    float a = float(i) * 2.399963 + turn;
    vec4 depth = texture(uDepth, vUv + vec2(cos(a), sin(a)) * r);
    // Light that the room bounces under a tool keeps its shadow from going black.
    blocked += min(depth.w, 1.0) * (depth.r > TOOL_DEPTH ? 0.7 : 1.0);
  }
  vec3 photons;
  blurPhotons(vUv, photons);
  outColor = vec4(1.0 - blocked / float(COUNT) + photons, 1.0);
}
