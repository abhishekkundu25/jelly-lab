import type { PerspectiveCamera } from "three";
import { Vector3 } from "three";

/** The mould in index.html that fills while the page loads, or nothing on a page without it. */
interface Loading {
  readonly root: HTMLElement;
  readonly rest: { readonly left: number; readonly top: number; readonly scale: number };
  step(fill: number, text?: string): void;
  stop(): void;
}
declare global {
  interface Window {
    loading?: Loading;
  }
}

/** Size of the drawing of the mould, as in index.html. */
const WIDTH = 382, HEIGHT = 417;
/** Seconds in which the drawing turns into the jelly. */
const LENGTH = 0.45;

const smooth = (from: number, to: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Fills the mould to the top. Resolves when the browser has seen it, since the start of the app blocks the page. */
export function fillUp(): Promise<void> {
  if (!window.loading) return Promise.resolve();
  window.loading.step(1, "Setting");
  return new Promise((done) => {
    // A hidden tab has no frames.
    setTimeout(done, 100);
    requestAnimationFrame(() => setTimeout(done));
  });
}

/**
 * Turns the drawn jelly into the real one: moves it to where that is on the screen, and fades. Returns what to call
 * after each frame, with the points on the skin of the real jelly. That returns false when it is over.
 */
export function openUp(camera: PerspectiveCamera, canvas: HTMLCanvasElement): (dt: number, skin: Float32Array) => boolean {
  const { loading } = window;
  if (!loading) return () => false;
  loading.stop();
  const { root, rest } = loading;
  const find = (name: string) => root.querySelector<HTMLElement>(name)!;
  const place = find(".place"), mould = find(".mould"), stone = find(".stone"), shade = find(".shade"), label = find("p");
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const point = new Vector3();
  let time = 0;
  label.style.opacity = "0";
  return (dt, skin) => {
    time += dt;
    const t = time / LENGTH;
    if (t >= 1) {
      root.remove();
      delete window.loading;
      return false;
    }
    const fade = 1 - smooth(0, 0.5, t);
    stone.style.opacity = shade.style.opacity = `${fade}`;
    mould.style.opacity = `${1 - smooth(0.2, 0.85, t)}`;
    if (still || skin.length === 0) return true;
    const page = canvas.getBoundingClientRect();
    let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
    for (let i = 0; i < skin.length; i += 12) {
      point.set(skin[i]!, skin[i + 1]!, skin[i + 2]!).project(camera);
      const x = page.left + ((point.x + 1) / 2) * page.width, y = page.bottom - ((point.y + 1) / 2) * page.height;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    const near = smooth(0, 0.25, t);
    const x = mix(rest.left, left, near), y = mix(rest.top, top, near);
    const wide = mix(rest.scale, (right - left) / WIDTH, near), high = mix(rest.scale, (bottom - top) / HEIGHT, near);
    place.style.transform = `translate(${x}px, ${y}px) scale(${wide}, ${high})`;
    return true;
  };
}
