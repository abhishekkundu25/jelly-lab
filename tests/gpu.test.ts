import { describe, expect, it } from "vitest";
import type { MouldId } from "../src/core/types.ts";
import { createMould } from "../src/geometry/index.ts";
import { CELL_LANES, CONTACT_LANES, createPlan, MOST_POINTS, STARTS } from "../src/gpu/plan.ts";

/** One thing that a substep does to a node: it starts it, or solves a cell or group. */
interface Touch { readonly tick: number; readonly substep: number; readonly order: number }

const moulds: [MouldId, number][] = [["pudding", 0.05], ["ring", Infinity], ["bear", Infinity]];

describe.each(moulds)("schedule of the %s with a foot of %d", (mould, footHeight) => {
  const plan = createPlan(createMould(mould), footHeight);
  const { jobs, body, schedule: { period, span, tick, lane, startTick, startLane } } = plan;

  it("does the same to every node in the same order as the sequential solver", () => {
    const touches: Touch[][] = Array.from({ length: body.nodeCount }, () => []);
    for (let substep = 0; substep < 4; substep++) {
      startTick.forEach((t, node) => touches[node].push({ tick: t + substep * period, substep, order: -1 }));
      jobs.forEach(({ nodes }, order) => {
        for (const node of nodes) touches[node].push({ tick: tick[order] + substep * period, substep, order });
      });
    }
    for (const own of touches) {
      own.sort((a, b) => a.tick - b.tick);
      for (let i = 1; i < own.length; i++) {
        // Two in one tick would race.
        expect(own[i].tick).toBeGreaterThan(own[i - 1].tick);
        const sameSubstep = own[i].substep === own[i - 1].substep;
        expect(sameSubstep ? own[i].order > own[i - 1].order : own[i].substep === own[i - 1].substep + 1).toBe(true);
      }
    }
  });

  it("gives every thread at most one job at a time", () => {
    const taken = new Set<string>();
    const take = (kind: string, t: number, l: number, lanes: number) => {
      expect(l).toBeLessThan(lanes);
      const key = `${kind} ${t % period} ${l}`;
      expect(taken.has(key)).toBe(false);
      taken.add(key);
    };
    jobs.forEach(({ isContact }, j) => {
      take(isContact ? "contact" : "cell", tick[j], lane[j], isContact ? CONTACT_LANES : CELL_LANES);
      expect(tick[j]).toBeLessThan(span);
    });
    startTick.forEach((t, node) => take("start", t, startLane[node], STARTS * CONTACT_LANES));
  });

  it("covers every contact point of the foot once, in the order of the reference", () => {
    const seen = plan.groups.flatMap(({ first, count }) => Array.from({ length: count }, (_, i) => first + i));
    expect(seen).toEqual(Array.from(plan.contacts, (_, i) => i));
    for (const { count } of plan.groups) expect(count).toBeLessThanOrEqual(MOST_POINTS);
    const { rest } = body.shape.surface;
    const foot = Array.from(body.contacts.keys()).filter((i) => rest[3 * body.contacts[i] + 1] < footHeight);
    expect(Array.from(plan.contacts)).toEqual(foot);
  });
});
