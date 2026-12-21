in vec3 vEnergy;
flat in float vRadius;
out vec4 outColor;
void main() {
  vec2 d = (gl_PointCoord - 0.5) * 2.0 * ceil(vRadius) / vRadius;
  float k = max(1.0 - dot(d, d), 0.0);
  outColor = vec4(vEnergy * k * k, 1.0);
}
