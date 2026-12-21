// Height of a tool, with no normal, since light does not refract through it.
in float vHeight;
out vec4 outColor;
void main() {
  outColor = vec4(0.0, 0.0, 0.0, max(vHeight, 0.0));
}
