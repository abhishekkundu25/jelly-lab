// Optical depth along the light. The ground projection mirrors winding, so back-facing means lit.
in float vHeight;
flat in int vFlavour;
flat in float vStrength;
out vec4 outColor;
uniform vec3 uLight;
uniform vec3 uExtinction[FLAVOURS];
void main() {
  float lit = gl_FrontFacing ? -1.0 : 1.0;
  float path = lit * vHeight / abs(uLight.y);
  outColor = vec4(uExtinction[vFlavour] * vStrength * path, max(lit, 0.0));
}
