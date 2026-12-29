// The room as a surface of some roughness mirrors it that is looked at from straight above. After the PMREMGenerator of three.js
// r188 (MIT License, see THIRD_PARTY.md).
in vec2 vUv;
out vec4 outColor;
uniform int uFace;
uniform float uRough;
uniform samplerCube uSource;
#ifdef EVEN
uniform float uCopy; // a small copy of the room, of which every point counts
uniform int uAcross; // its size. Were it a constant, the loops would be written out
#else
uniform float uSpread;
const uint READS = 256u;

float turnedOver(uint bits) {
  bits = (bits << 16u) | (bits >> 16u);
  bits = ((bits & 0x55555555u) << 1u) | ((bits & 0xAAAAAAAAu) >> 1u);
  bits = ((bits & 0x33333333u) << 2u) | ((bits & 0xCCCCCCCCu) >> 2u);
  bits = ((bits & 0x0F0F0F0Fu) << 4u) | ((bits & 0xF0F0F0F0u) >> 4u);
  bits = ((bits & 0x00FF00FFu) << 8u) | ((bits & 0xFF00FF00u) >> 8u);
  return float(bits) * 2.3283064365386963e-10;
}
#endif

void main() {
  vec3 n = normalize(faceDirection(vUv, uFace)), sum = vec3(0.0);
  float alpha = uRough * uRough, a2 = alpha * alpha, all = 0.0;
#ifdef EVEN
  float texel = 2.0 / float(uAcross);
  for (int face = 0; face < 3; face++)
    for (int y = 0; y < uAcross; y++)
      for (int x = 0; x < uAcross; x++) {
        vec2 uv = (vec2(x, y) + 0.5) * texel - 1.0;
        vec3 dir = face == 0 ? vec3(1.0, uv) : face == 1 ? vec3(uv.x, 1.0, uv.y) : vec3(uv, 1.0);
        float near = inversesqrt(1.0 + dot(uv, uv)), cosine = dot(n, dir);
        // Of two points that face each other only one lies above the surface.
        dir *= cosine < 0.0 ? -1.0 : 1.0;
        cosine = abs(cosine) * near;
        float d = 1.0 + a2 + (a2 - 1.0) * cosine, weight = cosine * near * near * near / (d * d);
        sum += textureLod(uSource, dir, uCopy).rgb * weight;
        all += weight;
      }
#else
  if (uRough < 0.001) {
    outColor = vec4(textureLod(uSource, n, 0.0).rgb, 1.0);
    return;
  }
  vec3 across = normalize(cross(abs(n.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0), n)), along = cross(n, across);
  for (uint i = 0u; i < READS; i++) {
    float u = float(i) / float(READS), by = 1.0 / (1.0 - u + a2 * u), cosine = (1.0 - u - a2 * u) * by;
    if (cosine <= 0.0) continue;
    float angle = 6.283185307179586 * turnedOver(i), sine = 2.0 * alpha * sqrt(u * (1.0 - u)) * by;
    vec3 dir = n * cosine + (across * cos(angle) + along * sin(angle)) * sine;
    sum += textureLod(uSource, dir, max(log2(a2 * by) + uSpread, 0.0)).rgb * cosine;
    all += cosine;
  }
#endif
  outColor = vec4(sum / all, 1.0);
}
