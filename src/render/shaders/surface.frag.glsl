// One peeled interface of the jelly. A closed seam is not an interface, so its faces are dropped.
in vec3 vNormal;
in vec3 vRest;
in float vZ;
in float vGap;
flat in float vCode;
layout(location = 0) out vec4 outNormalZ;
layout(location = 1) out vec4 outRestCode;
uniform sampler2D uPrevious;
uniform sampler2D uOpaqueDepth;
uniform vec2 uTargetSize;
uniform vec2 uClip;
uniform float uFocusZ;

const float SEAM = 0.004;

void main() {
  if (vGap < SEAM) discard;
  vec2 uv = gl_FragCoord.xy / uTargetSize;
#ifdef BEHIND
  ivec2 size = textureSize(uPrevious, 0);
  float previous = texelFetch(uPrevious, ivec2(uv * vec2(size)), 0).w;
#ifdef FRONT
  // The previous layer can have twice the resolution, so on a slope its depth is off by part of a pixel.
  if (previous < -50.0 || vZ < previous + 0.0015 + 0.75 * fwidth(vZ)) discard;
#else
  if (previous < 50.0 && vZ < previous + 0.0005) discard;
#endif
#endif
#ifdef FRONT
  float d = texture(uOpaqueDepth, uv).r * 2.0 - 1.0;
  float opaqueZ = 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - d * (uClip.y - uClip.x)) - uFocusZ;
  if (vZ > opaqueZ + 0.004) discard;
#endif
  outNormalZ = vec4(normalize(vNormal), vZ);
  outRestCode = vec4(vRest, vCode + 1.0);
}
