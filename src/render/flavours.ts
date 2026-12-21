type Rgb = readonly [number, number, number];

export interface Flavour {
  id: string;
  name: string;
  /** CSS colour */
  swatch: string;
  /** Absorption per world unit of path, linear rgb. */
  absorb: Rgb;
  /** Scattering per world unit of path, linear rgb. */
  scatter: Rgb;
  /** Blur of what is seen through one unit of jelly, in mip levels. */
  haze: number;
  /** Chance that a bubble cell holds an air bubble. */
  bubbles: number;
  /** Forward scattering, 0 to 1. */
  anisotropy: number;
}

export const FLAVOURS: readonly Flavour[] = [
  { id: "strawberry", name: "Strawberry", swatch: "#d8162f", absorb: [0.4, 2.9, 2.15], scatter: [0.22, 0.05, 0.05], haze: 0.5, bubbles: 0.1, anisotropy: 0.55 },
  { id: "lime", name: "Lime", swatch: "#5fb81e", absorb: [0.74, 0.25, 2.4], scatter: [0.1, 0.17, 0.05], haze: 0.45, bubbles: 0.12, anisotropy: 0.55 },
  { id: "orange", name: "Orange", swatch: "#f57c0a", absorb: [0.09, 0.72, 3.4], scatter: [0.2, 0.09, 0.03], haze: 0.6, bubbles: 0.1, anisotropy: 0.5 },
  { id: "blueberry", name: "Blueberry", swatch: "#4b3ab8", absorb: [0.98, 1.9, 0.42], scatter: [0.07, 0.06, 0.18], haze: 0.5, bubbles: 0.1, anisotropy: 0.55 },
  { id: "lychee", name: "Lychee milk", swatch: "#f4ece2", absorb: [0.02, 0.07, 0.16], scatter: [5.2, 5.1, 4.9], haze: 3, bubbles: 0.03, anisotropy: 0.35 },
  { id: "cola", name: "Cola", swatch: "#5a230c", absorb: [0.55, 1.7, 3.8], scatter: [0.09, 0.05, 0.02], haze: 0.4, bubbles: 0.2, anisotropy: 0.6 },
];

export function flavourIndex(flavour: Flavour): number {
  const index = FLAVOURS.findIndex((f) => f.id === flavour.id);
  if (index < 0) throw new Error(`Unknown flavour: ${flavour.id}`);
  return index;
}
