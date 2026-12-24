import type { Quality } from "./stage";

/** What a GPU can do. */
export interface Strength {
  /** The quality to begin with. */
  readonly begin: Quality;
  /** It never has to draw more pixels, whatever the quality. */
  readonly mostPixels: number;
}

/** Without a GPU, or as good as that. */
export const NONE: Strength = { begin: "low", mostPixels: 3e5 };
/** Built into a processor, or old. */
const WEAK: Strength = { begin: "low", mostPixels: 1.4e6 };
const UNKNOWN: Strength = { begin: "medium", mostPixels: 4.2e6 };
const STRONG: Strength = { begin: "high", mostPixels: 4.2e6 };

const KINDS: readonly (readonly [RegExp, Strength])[] = [
  [/SwiftShader|llvmpipe|softpipe|Basic Render/i, NONE],
  [/Apple|\bRTX\b|GTX (9[78]0(?!M)|1\d{3})|Radeon (RX|Pro) |Arc\(TM\) [AB]\d/i, STRONG],
  // Only now those whose names begin alike.
  [/Intel|Radeon\(TM\)|Vega|Radeon (HD|R\d)|GeForce|Quadro|Mali|Adreno[^\d]*[1-6]\d\d|PowerVR/i, WEAK],
];

/** Milliseconds for the room and the stone, which are the same work everywhere. An M6 needs 25. */
const SLOW = 300, HOPELESS = 1500;

const least = (...all: Strength[]) => all.reduce((a, b) => (b.mostPixels < a.mostPixels || (b.mostPixels === a.mostPixels && b.begin !== "high") ? b : a));

/** What one can expect of a GPU by its name. */
export const strengthOf = (name: string): Strength => KINDS.find(([pattern]) => pattern.test(name))?.[1] ?? UNKNOWN;

/**
 * The same, once it has shown how fast it is. A name can promise too much, for one in a laptop that saves power. On
 * Direct3D no real GPU counts as none for that, because so few pixels would be a mess on a large screen.
 */
export const strengthAfter = (known: Strength, time: number, isDirect3D = false): Strength =>
  time > HOPELESS && !isDirect3D ? least(known, NONE) : time > SLOW ? least(known, WEAK) : known;

/** Whether shaders go through the compiler of Direct3D. Some browsers keep the name to themselves, and on Windows it is almost always so. */
export const isOnDirect3D = (name: string, browser: string): boolean => /Direct3D/.test(name) || (/Windows/.test(browser) && !/OpenGL|Vulkan/.test(name));

/** The name of the GPU, or nothing where the browser keeps it to itself. */
export function nameOf(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
}
