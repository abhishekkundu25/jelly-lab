import type { Quality } from "../render";

const ORDER: readonly Quality[] = ["high", "medium", "low"];
/** Seconds per frame that still look smooth, and how long it must be missed before the picture gets simpler. */
const SMOOTH = 1 / 48;
const PATIENCE = 1.5;
/** Longer gaps are a hidden tab or a page that is loading, not slow drawing. */
const GAP = 0.25;

/** Watches the frame rate and lowers the quality for good when the machine cannot keep up. */
export class Governor {
  private average = 1 / 60;
  private late = 0;
  private settle = 2;
  quality: Quality = "high";

  /** Returns true when `quality` has changed. */
  watch(frame: number): boolean {
    if (frame > GAP) return false;
    if (this.settle > 0) {
      this.settle -= frame;
      return false;
    }
    this.average += (frame - this.average) * 0.05;
    this.late = this.average > SMOOTH ? this.late + frame : 0;
    const next = ORDER[ORDER.indexOf(this.quality) + 1];
    if (this.late < PATIENCE || !next) return false;
    this.quality = next;
    this.late = 0;
    this.average = 1 / 60;
    this.settle = 1;
    return true;
  }
}
