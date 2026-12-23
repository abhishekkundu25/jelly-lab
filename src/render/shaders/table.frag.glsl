in vec3 vWorld;
in vec3 vNormal;
out vec4 outColor;
uniform vec3 uEye;
uniform vec2 uTargetSize;
#ifndef PUDDLE
uniform sampler2D uMirror;
#endif
uniform sampler2D uMirrorSoft;

void main() {
  footX = dFdx(vWorld.xz);
  footY = dFdy(vWorld.xz);
  vec3 view = normalize(vWorld - uEye);
  vec3 n = normalize(vNormal);
  if (n.y < 0.98) {
    vec3 side = stoneAlbedo(vWorld.xz + vWorld.y, 0.0) * textureLod(uSoftEnvironment, n, 0.0).rgb;
    outColor = vec4(side, 1.0);
    return;
  }

  vec2 xz = vWorld.xz;
  float grain = stoneAt(xz / STONE_SIZE, footX / STONE_SIZE, footY / STONE_SIZE, 0.0).a;
#ifdef PUDDLE
  float along = meetPuddle(uEye, view), cover = 0.0;
  vec3 puddle = vec3(0.0);
  if (along > 0.0) {
    vec3 point = uEye + view * along;
    cover = coverOf(point, 0.7 * length(footX));
    puddle = puddleSeen(point, view, footX, footY);
    outColor = vec4(puddle, 1.0);
    if (cover == 1.0) return;
  }
#endif
  vec4 film = filmAt(xz);
#ifdef PUDDLE
  vec3 diffuse = nearPuddle(xz) ? stoneBy(xz, footX, footY, film, vec3(1.0), 0.0) : litStone(xz, film, 0.0, 0.0);
#else
  vec3 diffuse = litStone(xz, film, 0.0, 0.0);
#endif

  vec3 stoneNormal = normalize(vec3((grain - 0.5) * 0.02, 1.0, (0.5 - grain) * 0.02));

  float cosView = max(-view.y, 0.0);
  float schlick = pow(1.0 - cosView, 5.0);
  vec3 open = min(ambientAt(xz), vec3(1.0));
  float openness = luminance(open) * mix(1.0, luminance(min(keyAt(xz, 2.0), vec3(1.0))), 0.35);

  vec2 screen = gl_FragCoord.xy / uTargetSize;
  vec3 dry = textureLod(uSoftEnvironment, reflect(view, stoneNormal), 0.0).rgb * mix(1.0, openness, 0.5);
  vec4 smeared = textureLod(uMirrorSoft, screen, 0.0);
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
  }

  outColor = vec4(min(diffuse + mirrored, vec3(40.0)), 1.0);
#ifdef PUDDLE
  outColor.rgb = mix(outColor.rgb, puddle, cover);
#endif
}
