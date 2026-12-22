in vec2 vAcross;
in float vLight;
flat in float vSharpness;
out vec4 outColor;
void main() {
  float taper = pow(1.0 - vAcross.y, 1.6) * smoothstep(0.0, 0.1, vAcross.y);
  float off = abs(vAcross.x);
  float core = exp(-off * off * vSharpness) * sqrt(vSharpness / 60.0) * taper;
  float halo = pow(1.0 - off, 2.5) * taper;
  vec3 color = vec3(0.45, 1.0, 0.65) * core * 4.5 + vec3(0.04, 1.0, 0.35) * halo * 0.8;
  outColor = vec4(color, 0.8 * core + 0.3 * halo) * vLight;
}
