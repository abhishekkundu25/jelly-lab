// Each drop that has landed is a round spot on the map of the pools, where it melts together with its neighbours.
precision highp float;
precision highp int;
in vec4 drop; // place on the table, radius, medium
flat out int vMedium;
uniform float uHalf;
uniform float uSize;
void main() {
  vMedium = int(drop.w + 0.5);
  gl_Position = vec4(drop.xy / uHalf, 0.0, 1.0);
  gl_PointSize = drop.z / uHalf * uSize;
}
