flat in int vMedium;
out vec4 outColor;
uniform vec3 uAbsorb[MEDIA];
void main() {
  vec2 p = 2.0 * gl_PointCoord - 1.0;
  float inside = max(1.0 - dot(p, p), 0.0);
  outColor = vec4(clamp(uAbsorb[vMedium] * 0.22, 0.0, 1.0), 1.0) * inside * inside;
}
