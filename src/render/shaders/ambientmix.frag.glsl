in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTight;
uniform sampler2D uWide;
void main() {
  outColor = vec4(0.45 * textureLod(uTight, vUv, 0.0).rgb + 0.55 * textureLod(uWide, vUv, 0.0).rgb, 1.0);
}
