// The direct light that reaches the stone through the puddles and beside them, as a share of what would fall on it.
// Light that enters the surface near a place is followed down. What lands there is summed up, so the curved rim gathers
// it in bright lines, and the stone behind a heap lies in its shade.
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uPool;
uniform sampler2D uPoolDye;
uniform vec4 uPoolFrame;
uniform float uPoolTop;
uniform vec3 uToKey;

const int ALONG = 22, ACROSS = 9;
// How far light that lands at one place is spread, and how high a puddle can be for all of it to be found.
const float SPREAD = 0.013, HIGHEST = 0.3;

vec4 shapeAt(vec2 xz) { return textureLod(uPool, (xz - uPoolFrame.xy) * uPoolFrame.zw, 0.0); }
float heightAt(vec2 xz) { return heightOf(shapeAt(xz).x); }

void main() {
  vec2 xz = vUv / uPoolFrame.zw + uPoolFrame.xy;
  vec2 lean = uToKey.xz / uToKey.y, towards = normalize(lean), beside = vec2(-towards.y, towards.x);
  // From where the light comes that lands here.
  float from = -2.0 * SPREAD, to = 2.0 * SPREAD + min(uPoolTop, HIGHEST) * length(lean), side = 2.8 * SPREAD;
  vec3 sum = vec3(0.0);
  float all = 0.0;
  for (int j = 0; j < ACROSS; j++)
    for (int i = 0; i < ALONG; i++) {
      float a = mix(from, to, (float(i) + 0.5) / float(ALONG)), b = mix(-side, side, (float(j) + 0.5) / float(ACROSS));
      vec2 q = xz + towards * a + beside * b, off = vec2(a, b) / SPREAD;
      all += exp(-dot(off, off));
      vec4 shape = shapeAt(q);
      vec3 n = normalOf(shape), dir = refract(-uToKey, n, 1.0 / LIQUID_IOR);
      float height = heightOf(shape.x), way = height / max(-dir.y, 0.1);
      vec2 lands = q + dir.xz * way - xz;
      float near = exp(-dot(lands, lands) / (SPREAD * SPREAD));
      if (near < 0.01) continue;
      float lit = 1.0;
      for (int k = 1; k <= 4; k++) {
        float up = max(uPoolTop - height, 0.0) * float(k * k) / 16.0;
        lit = min(lit, 1.0 - smoothstep(0.0, 0.012, heightAt(q + lean * up) - height - up - 0.002));
      }
      float enters = max(dot(n, uToKey), 0.0) / (n.y * uToKey.y);
      vec3 dye = textureLod(uPoolDye, (q - uPoolFrame.xy) * uPoolFrame.zw, 0.0).rgb;
      sum += near * lit * enters * (way > 0.0 ? passed(dye, way) : vec3(1.0));
    }
  // Beside a puddle some of the room is hidden.
  float hidden = 0.0;
  for (int i = 0; i < 12; i++) {
    float angle = float(i) * 2.399963, r = 0.09 * sqrt((float(i) + 0.5) / 12.0);
    hidden += heightAt(xz + r * vec2(cos(angle), sin(angle))) / 12.0;
  }
  outColor = vec4(sum / all, heightAt(xz) > 0.0 ? 1.0 : 1.0 - 0.6 * smoothstep(0.0, 0.05, hidden));
}
