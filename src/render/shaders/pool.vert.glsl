// A square for each tile of the maps of the puddles.
precision highp float;
in vec2 aTile;
uniform vec2 uTiles; // along the edges of the maps
void main() {
  vec2 corner = vec2(gl_VertexID == 1 || gl_VertexID == 2 || gl_VertexID == 4, gl_VertexID == 2 || gl_VertexID == 4 || gl_VertexID == 5);
  gl_Position = vec4((aTile + corner) / uTiles * 2.0 - 1.0, 0.0, 1.0);
}
