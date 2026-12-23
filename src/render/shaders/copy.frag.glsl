in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSource;
void main() { outColor = vec4(min(textureLod(uSource, vUv, 0.0).rgb, vec3(40.0)), 1.0); }
