in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSource;
void main() {
  float own = blurAt(vUv);
  vec2 aspect = vec2(float(textureSize(uSource, 0).y) / float(textureSize(uSource, 0).x), 1.0);
  float radius = max(abs(own), 0.0012);
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 28; i++) {
    float r = sqrt((float(i) + 0.5) / 28.0) * radius;
    float a = float(i) * 2.399963;
    vec2 q = vUv + vec2(cos(a), sin(a)) * r * aspect;
    float other = blurAt(q);
    float w = other < own - 0.001 ? smoothstep(0.0, 1.0, abs(other) / max(r, 1e-5)) : 1.0;
    w = max(w, 0.001);
    sum += w * min(textureLod(uSource, q, 0.0).rgb, vec3(12.0));
    total += w;
  }
  outColor = vec4(sum / total, abs(own));
}
