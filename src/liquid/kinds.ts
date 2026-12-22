/** How a liquid moves. All of them are thick: they creep, stretch into threads and come to rest in a layer. */
export interface Thickness {
  /** Speed at which it runs out of an opening, per unit of depth. */
  readonly pour: number;
  /** Speed at which a thread of it falls in the end, and runs down jelly. */
  readonly fall: number;
  readonly crawl: number;
  /** How much of its speed a bit of it takes over from its neighbours at once, below 1. */
  readonly drag: number;
  /** How readily it spreads on the table, and the depth at which it no longer does. */
  readonly spread: number;
  readonly stand: number;
  /** How much of a wave in it is left after a radian, as the damping ratio. */
  readonly damping: number;
}

const HONEY: Thickness = { pour: 1.4, fall: 2.2, crawl: 0.8, drag: 0.95, spread: 260, stand: 0.052, damping: 0.62 };

/** By the id of the flavour. */
const KINDS: Record<string, Thickness> = {
  honey: HONEY,
  cherry: { pour: 2, fall: 3, crawl: 1.2, drag: 0.8, spread: 420, stand: 0.042, damping: 0.42 },
  raspberry: { pour: 2.8, fall: 3.6, crawl: 1.7, drag: 0.6, spread: 600, stand: 0.036, damping: 0.3 },
};

export const thicknessOf = (liquid: string): Thickness => KINDS[liquid] ?? HONEY;
