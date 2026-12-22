import { showTerms } from "./reuse";

/** Edits of the text of shaders. */
export const sources: ((source: string) => string)[] = [];

/** Changes how the page uses WebGL, to try an idea without touching the renderer. */
export function tweak(ideas: readonly string[]): void {
  const gl = WebGL2RenderingContext.prototype;
  const { shaderSource } = gl;
  gl.shaderSource = function (shader, source) {
    shaderSource.call(this, shader, sources.reduce((text, edit) => edit(text), source));
  };
  if (ideas.includes("terms")) showTerms();
  const { bindFramebuffer, drawArrays, clear } = gl;
  let bound: WebGLFramebuffer | null = null, used = false, depth = false;
  const hasDepth = new WeakMap<WebGLFramebuffer, boolean>();
  const { framebufferTexture2D, framebufferRenderbuffer } = gl;
  gl.framebufferTexture2D = function (target, attachment, ...rest) {
    if (attachment === this.DEPTH_ATTACHMENT && bound) hasDepth.set(bound, false);
    framebufferTexture2D.call(this, target, attachment, ...rest);
  };
  gl.framebufferRenderbuffer = function (target, attachment, ...rest) {
    if (bound) hasDepth.set(bound, true);
    framebufferRenderbuffer.call(this, target, attachment, ...rest);
  };
  gl.bindFramebuffer = function (target, framebuffer) {
    if (target !== this.READ_FRAMEBUFFER && framebuffer !== bound) {
      // The depth of a render buffer is never read, so it needs no way back to memory.
      if (ideas.includes("depth") && used && bound && depth) this.invalidateFramebuffer(this.FRAMEBUFFER, [this.DEPTH_ATTACHMENT]);
      used = false;
      bound = framebuffer;
      depth = !!framebuffer && !!hasDepth.get(framebuffer);
    }
    bindFramebuffer.call(this, target, framebuffer);
  };
  gl.clear = function (mask) { used = true; clear.call(this, mask); };
  const { drawElements } = gl;
  gl.drawElements = function (...a) { used = true; drawElements.apply(this, a); };
  gl.drawArrays = function (mode, first, count) {
    // A triangle that covers the whole target needs nothing of what was there.
    if (count === 3 && !used && !this.isEnabled(this.SCISSOR_TEST) && !this.isEnabled(this.BLEND)) {
      if (ideas.includes("clear")) clear.call(this, this.COLOR_BUFFER_BIT);
      if (ideas.includes("invalidate")) this.invalidateFramebuffer(this.FRAMEBUFFER, [bound ? this.COLOR_ATTACHMENT0 : this.COLOR]);
    }
    used = true;
    drawArrays.call(this, mode, first, count);
  };
}
