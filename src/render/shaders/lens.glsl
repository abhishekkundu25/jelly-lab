uniform sampler2D uOpaqueDepth;
uniform sampler2D uFrontNormal;
uniform vec2 uClip;
uniform float uFocusZ;
uniform float uFocusShift;
uniform float uAperture;

// Signed blur radius as a fraction of the image height; z is measured from the focus plane.
float blurAt(vec2 uv) {
  float d = texture(uOpaqueDepth, uv).r * 2.0 - 1.0;
  float z = 2.0 * uClip.x * uClip.y / (uClip.y + uClip.x - d * (uClip.y - uClip.x)) - uFocusZ;
  z = min(z, texture(uFrontNormal, uv).w) - uFocusShift;
  float beyond = sign(z) * max(abs(z) - 1.05, 0.0);
  return clamp(uAperture * beyond / max(uFocusZ + uFocusShift + z, 0.5), -0.007, 0.011);
}
