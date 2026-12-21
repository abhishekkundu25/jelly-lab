// Jelly reflected in the table plane.
precision highp float;
in vec3 position;
in vec3 normal;
in float code;
in float gap;
out vec3 vNormal;
out vec3 vWorld;
out float vGap;
flat out int vFlavour;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
void main() {
  vNormal = normal;
  vWorld = position;
  vGap = gap;
  vFlavour = int(code + 0.5) >> 2;
  gl_Position = projectionMatrix * viewMatrix * vec4(position.x, -position.y, position.z, 1.0);
}
