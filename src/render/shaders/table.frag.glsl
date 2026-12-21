in vec3 vWorld;
in vec3 vNormal;
out vec4 outColor;
uniform vec3 uEye;
uniform vec2 uTargetSize;
uniform sampler2D uMirror;

vec3 mirrorAt(vec2 uv, float spread, out float cover) {
  vec4 sum = vec4(0.0);
  float aspect = uTargetSize.y / uTargetSize.x;
  for (int i = 0; i < 12; i++) {
    float r = sqrt((float(i) + 0.5) / 12.0) * spread;
    float a = float(i) * 2.399963 + interleavedNoise(gl_FragCoord.xy) * 6.283;
    sum += texture(uMirror, uv + vec2(cos(a) * aspect * 0.8, sin(a) * 1.2) * r);
  }
  cover = sum.a / 12.0;
  return sum.rgb / 12.0;
}

void main() {
  vec3 view = normalize(vWorld - uEye);
  vec3 n = normalize(vNormal);
  if (n.y < 0.98) {
    vec3 side = stoneAlbedo(vWorld.xz + vWorld.y, 0.0) * texture(uSoftEnvironment, n).rgb;
    outColor = vec4(side, 1.0);
    return;
  }

  vec2 xz = vWorld.xz;
  float grain = texture(uStone, xz / STONE_SIZE).a;
  vec4 film = filmAt(xz, grain);
  vec3 diffuse = tableDiffuse(xz, 0.0, 0.0);

  float e = 0.012;
  vec2 slope = vec2(
    textureLod(uWetMap, (xz + vec2(e, 0.0)) / (2.0 * WET_HALF) + 0.5, 2.0).w - textureLod(uWetMap, (xz - vec2(e, 0.0)) / (2.0 * WET_HALF) + 0.5, 2.0).w,
    textureLod(uWetMap, (xz + vec2(0.0, e)) / (2.0 * WET_HALF) + 0.5, 2.0).w - textureLod(uWetMap, (xz - vec2(0.0, e)) / (2.0 * WET_HALF) + 0.5, 2.0).w);
  vec3 stoneNormal = normalize(vec3((grain - 0.5) * 0.02, 1.0, (0.5 - grain) * 0.02));
  vec3 wetNormal = normalize(vec3(-slope.x * 0.6, 1.0, -slope.y * 0.6));

  float cosView = max(-view.y, 0.0);
  float schlick = pow(1.0 - cosView, 5.0);
  vec3 open = min(ambientAt(xz), vec3(1.0));
  float openness = luminance(open) * mix(1.0, luminance(min(keyAt(xz, 2.0), vec3(1.0))), 0.35);

  vec2 screen = gl_FragCoord.xy / uTargetSize;
  float cover;
  vec3 mirrored = mirrorAt(screen, 0.022, cover);
  vec3 dry = texture(uSoftEnvironment, reflect(view, stoneNormal)).rgb * mix(1.0, openness, 0.5);
  dry = dry * (1.0 - cover) + mirrored;
  float dryF = (0.028 + 0.5 * schlick) * (0.75 + 0.5 * grain);

  float wetCover;
  vec3 wetMirror = mirrorAt(screen + wetNormal.xz * 0.03, 0.002, wetCover);
  vec3 wet = textureLod(uEnvironment, reflect(view, wetNormal), 1.0).rgb * (1.0 - wetCover) + wetMirror;
  float wetF = 0.022 + 0.978 * schlick;

  outColor = vec4(diffuse + mix(dry * dryF, wet * wetF, film.w), 1.0);
}
