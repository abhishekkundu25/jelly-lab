in float vHeight;
flat in int vFlavour;
out vec4 outColor;
uniform vec3 uAbsorb[FLAVOURS];
void main() {
  float wet = 1.0 - smoothstep(0.012, 0.03, vHeight);
  if (wet <= 0.0) discard;
  outColor = vec4(clamp(uAbsorb[vFlavour] * 0.22, 0.0, 1.0) * wet, wet);
}
