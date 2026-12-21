in vec3 vWorld;
in vec3 vNormal;
out vec4 outColor;
uniform vec3 uEye;
uniform vec2 uTargetSize;
uniform sampler2D uMirror;
uniform sampler2D uMirrorSoft;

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
  vec3 dry = texture(uSoftEnvironment, reflect(view, stoneNormal)).rgb * mix(1.0, openness, 0.5);
  vec4 smeared = texture(uMirrorSoft, screen);
  dry = dry * (1.0 - smeared.a) + smeared.rgb;
  float dryF = (0.028 + 0.5 * schlick) * (0.75 + 0.5 * grain);

  vec4 clear = texture(uMirror, screen + wetNormal.xz * 0.03);
  vec3 wet = textureLod(uEnvironment, reflect(view, wetNormal), 1.0).rgb * (1.0 - clear.a) + clear.rgb;
  float wetF = 0.022 + 0.978 * schlick;

  outColor = vec4(diffuse + mix(dry * dryF, wet * wetF, film.w), 1.0);
}
