import type { Vector4 } from "../core/vector";
import codeChunk from "./shaders/code.glsl?raw";
import common from "./shaders/common.glsl?raw";
import fullscreenVertex from "./shaders/fullscreen.vert.glsl?raw";
import { MOST_CORES, MOST_MOULDS } from "./cores";
import { LIQUIDS, MEDIA, PATTERNS } from "./flavours";
import { Shader, Shape, type Block, type Gpu, type ShaderOptions, type Target, type Uniforms } from "./gl";
import { patternBlock } from "./media";

/** Number of small lights in table.glsl. */
const GLOWS = 2;

/** `blocks` are those besides the patterns. */
export function shader({ vertex, fragment, defines, blocks = [], ...rest }: ShaderOptions): Shader {
  return new Shader({
    vertex: `${codeChunk}\n${vertex}`,
    fragment: `${common}\n${codeChunk}\n${fragment}`,
    defines: { MEDIA: MEDIA.length, FIRST_LIQUID: MEDIA.length - LIQUIDS.length, PATTERNS: PATTERNS.length, CORES: MOST_CORES, MOULDS_IN_USE: MOST_MOULDS, GLOWS, ...defines },
    blocks: [patternBlock, ...blocks],
    ...rest,
  });
}

/** A triangle that covers the screen, for a shader with fullscreen.vert.glsl. */
export const SCREEN = new Shape(3);

export function screenShader(fragment: string, uniforms: Uniforms, defines: Record<string, number> = {}, blocks: readonly Block[] = [], blend?: ShaderOptions["blend"]): Shader {
  return shader({ vertex: fullscreenVertex, fragment, uniforms, defines, blocks, blend, depth: "none" });
}

/** Draws a full-screen triangle. */
export class ScreenPass {
  private readonly shader: Shader;

  constructor(fragment: string, readonly uniforms: Uniforms, defines: Record<string, number> = {}, blocks: readonly Block[] = [], blend?: ShaderOptions["blend"]) {
    this.shader = screenShader(fragment, uniforms, defines, blocks, blend);
  }

  /** With an area, given in pixels from the lower left, the rest of the target stays as it is. See `Gpu.into` for the side and the copy. */
  draw(gpu: Gpu, target: Target | null, area: Vector4 | null = null, side = 0, copy = 0): void {
    gpu.into(target, side, copy);
    if (area) gpu.cut(area);
    gpu.draw(this.shader, SCREEN);
  }
}
