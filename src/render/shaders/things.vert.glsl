// The tools and the machine.
precision highp float;
in vec3 position;
in vec3 normal;
in vec2 uv;
in vec3 colour;
out vec3 vEye; // from here to the eye. All directions are as seen by it
out vec3 vNormal;
out vec2 vUv;
out vec3 vTint;
out float vHeight;
uniform mat4 modelMatrix;
uniform mat4 uSeen; // from the thing to what the eye sees, also in a mirror. It turns but never stretches
uniform mat4 projectionMatrix;
void main() {
  vec4 seen = uSeen * vec4(position, 1.0);
  vEye = -seen.xyz;
  vNormal = normalize(mat3(uSeen) * normal);
  vUv = uv;
  vTint = colour;
  vHeight = (modelMatrix * vec4(position, 1.0)).y;
  gl_Position = projectionMatrix * seen;
}
