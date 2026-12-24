import { expect, test } from "vitest";
import { afterLoss, mayTry, type Losses } from "../src/app/trouble";

const DAY = 86_400_000, BROWSER = "Chrome 159", NEXT = "Chrome 160";

/** Visits every day a PC whose GPU is lost whenever the full jelly is tried. Returns the days on which that was so. */
function visit(days: number, browserOn: (day: number) => string = () => BROWSER): number[] {
  const lost: number[] = [];
  let losses: Losses | null = null;
  for (let day = 0; day < days; day++) {
    // A bit later each day, so that a wait of a day is over the next day.
    const now = DAY * 1000 + day * (DAY + 60_000), browser = browserOn(day);
    if (!mayTry(losses, now, browser)) continue;
    losses = afterLoss(losses, now, browser);
    lost.push(day);
  }
  return lost;
}

test("a browser that has never lost its GPU tries the full jelly", () => {
  expect(mayTry(null, 0, BROWSER)).toBe(true);
});

test("one loss is not for ever, but not on the next visit either", () => {
  const losses = afterLoss(null, 0, BROWSER);
  expect(mayTry(losses, 60_000, BROWSER)).toBe(false);
  expect(mayTry(losses, 2 * DAY, BROWSER)).toBe(true);
});

test("a PC that never copes loses its GPU three times in a year, and once more for each new version of the browser", () => {
  expect(visit(365)).toEqual([0, 1, 5]);
  expect(visit(365, (day) => (day < 100 ? BROWSER : day < 200 ? NEXT : "Chrome 161"))).toEqual([0, 1, 5, 100, 200]);
});

test("a lighter jelly gets all its chances again", () => {
  const old: Losses = { browser: BROWSER, jelly: 0, count: 9, last: 0 };
  expect(mayTry(old, 1, BROWSER)).toBe(true);
  expect(afterLoss(old, 1, BROWSER).count).toBe(1);
});
