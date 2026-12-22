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
  vec4 film = filmAt(xz);
  vec3 diffuse = litStone(xz, film, 0.0, 0.0);

  vec3 stoneNormal = normalize(vec3((grain - 0.5) * 0.02, 1.0, (0.5 - grain) * 0.02));

  float cosView = max(-view.y, 0.0);
  float schlick = pow(1.0 - cosView, 5.0);
  vec3 open = min(ambientAt(xz), vec3(1.0));
  float openness = luminance(open) * mix(1.0, luminance(min(keyAt(xz, 2.0), vec3(1.0))), 0.35);

  vec2 screen = gl_FragCoord.xy / uTargetSize;
  vec3 dry = texture(uSoftEnvironment, reflect(view, stoneNormal)).rgb * mix(1.0, openness, 0.5);
  vec4 smeared = texture(uMirrorSoft, screen);
  dry = dry * (1.0 - smeared.a) + smeared.rgb;
  float dryF = (0.028 + 0.5 * schlick) * (0.75 + 0.5 * grain);

  // The film is too thin to be a mirror. It smooths the stone, so the room shows softly in it.
  vec3 mirrored = dry * dryF;
  if (film.w > 0.0) {
    vec4 clear = textureLod(uMirror, screen, 0.0);
    vec3 moist = min(textureLod(uEnvironment, reflect(view, stoneNormal), 4.5).rgb, vec3(1.4)) * openness;
    moist = moist * (1.0 - clear.a) + clear.rgb;
    float moistF = 0.03 + 0.6 * schlick;
    mirrored = mix(mirrored, moist * moistF, 0.6 * min(film.w, 1.0));
    float pool = film.w - 1.0;
    if (pool > 0.0) {
      // A pool is a mirror, and its rounded rim catches the window.
      vec2 e = vec2(1.6 / float(textureSize(uWetMap, 0).x), 0.0), uv = xz / (2.0 * WET_HALF) + 0.5;
      vec2 slope = vec2(
        textureLod(uWetMap, uv + e.xy, 0.0).w - textureLod(uWetMap, uv - e.xy, 0.0).w,
        textureLod(uWetMap, uv + e.yx, 0.0).w - textureLod(uWetMap, uv - e.yx, 0.0).w);
      vec3 level = normalize(vec3(-0.55 * slope.x, 1.0, -0.55 * slope.y)), up = reflect(view, level);
      up.y = abs(up.y);
      vec4 beside = textureLod(uMirror, screen + 0.04 * level.xz, 0.0);
      vec3 room = min(textureLod(uEnvironment, up, 0.0).rgb, vec3(16.0)) * openness;
      room = room * (1.0 - beside.a) + beside.rgb;
      float shine = 0.022 + 0.978 * pow(1.0 - max(-dot(view, level), 0.0), 5.0);
      mirrored = mix(mirrored, room * shine, smoothstep(0.0, 0.12, pool));
    }
  }

  outColor = vec4(min(diffuse + mirrored, vec3(40.0)), 1.0);
}
