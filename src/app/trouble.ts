import type { Stage } from "../render";
import { cover, uncover } from "./loading";

/** Milliseconds that a browser has to give the GPU back to a page that can be seen. */
const PATIENCE = 4000;
/** The same for drawing everything again, once there is one. */
const LONG = 60_000;
/** Between two looks at whether it is back. */
const LOOK = 100;
/** Losing the GPU so many times, each within so many milliseconds of the one before, is no accident. */
const TOO_OFTEN = 3, AGAIN = 180_000;
/** Remembers across a reload when the GPU was lost. */
const LOST = "jelly-lab.lost";
/** Remembers for good how often it was lost over the full jelly. */
const LOSSES = "jelly-lab.losses";
/** A page of before remembered here to show the simple jelly for ever. */
const OUTDATED = "jelly-lab.plain";

/** Storage can be forbidden or full. */
export const memory = {
  get(store: () => Storage, key: string): string | null {
    try {
      return store().getItem(key);
    } catch {
      return null;
    }
  },
  set(store: () => Storage, key: string, text: string): void {
    try {
      store().setItem(key, text);
    } catch {
      // Then it is forgotten when the page is closed.
    }
  },
  remove(store: () => Storage, key: string): void {
    try {
      store().removeItem(key);
    } catch {
      // Then there is nothing.
    }
  },
};
const session = () => sessionStorage, local = () => localStorage;

/** Raise it when the full jelly has become lighter, and everybody tries it again. */
const JELLY = 1;
/** After so many losses the full jelly is only tried again in another version of the browser, and then once. */
const MOST_LOSSES = 3;
/** Milliseconds until it is tried again after the first loss. Each time it takes `LONGER` times as long. */
const WAIT = 86_400_000, LONGER = 4;

/** How often a browser has lost the GPU over the full jelly, and when last. */
export interface Losses {
  readonly browser: string;
  readonly jelly: number;
  readonly count: number;
  readonly last: number;
}

/** Whether to try the full jelly. A PC that never copes with it loses its GPU a few times, days apart, and not on every visit. */
export function mayTry(losses: Losses | null, now: number, browser: string): boolean {
  if (!losses || losses.jelly !== JELLY || losses.browser !== browser) return true;
  return losses.count < MOST_LOSSES && now - losses.last > WAIT * LONGER ** (losses.count - 1);
}

export function afterLoss(losses: Losses | null, now: number, browser: string): Losses {
  const before = losses?.jelly !== JELLY ? 0 : losses.browser === browser ? losses.count : Math.min(losses.count, MOST_LOSSES - 1);
  return { browser, jelly: JELLY, count: before + 1, last: now };
}

function lossesOf(text: string | null): Losses | null {
  try {
    const found = JSON.parse(text ?? "null") as Losses | null;
    return typeof found?.count === "number" && typeof found.last === "number" ? found : null;
  } catch {
    return null;
  }
}
const known = (): Losses | null => lossesOf(memory.get(local, LOSSES));

/** Whether the full jelly was too much for this browser not long ago. */
export function wasTooMuch(): boolean {
  memory.remove(local, OUTDATED);
  return !mayTry(known(), Date.now(), navigator.userAgent);
}

interface Notice {
  readonly title: string;
  readonly text?: string;
  readonly button?: string;
  onPress?(): void;
  /** What to send to whoever looks after this. */
  readonly details?: string;
}

/** What goes wrong with the GPU or in the page, told plainly, with a way out. */
export class Trouble {
  private box: HTMLElement | null = null;
  private readonly told: string[] = [];

  /** Called when there is a picture again, if something else than the full jelly has to become simpler. */
  onBack = (): void => {};

  constructor(private readonly stage: Stage, canvas: HTMLCanvasElement) {
    canvas.addEventListener("webglcontextlost", () => this.lost());
    addEventListener("error", ({ message, error }) => this.note(String((error as Error | undefined)?.stack ?? message)));
    addEventListener("unhandledrejection", ({ reason }) => this.note(String((reason as Error | undefined)?.stack ?? reason)));
  }

  /** Call it when the page has begun: there may already be programs that the driver could not make. */
  check(): void {
    if (this.stage.failures.length > 0) this.show({
      title: "This browser cannot draw all of the jelly", button: "Play anyway", onPress: () => this.hide(), details: this.report(),
      text: "Its graphics driver refuses a part of the picture. A newer driver or another browser may help.",
    });
  }

  /** Nothing goes on any more. */
  stuck(): void {
    this.show({ title: "The jelly got stuck", button: "Start again", onPress: () => location.reload(), details: this.report() });
  }

  hide(): void {
    this.box?.remove();
    this.box = null;
  }

  private note(text: string): void {
    if (this.told.length < 5) this.told.push(text);
  }

  /** The loading screen stands in for the picture until there is one again. Nobody has to know more than that. */
  private lost(): void {
    const now = Date.now(), [last = 0, count = 0] = (memory.get(session, LOST) ?? "").split(" ").map(Number);
    const times = now - last < AGAIN ? count + 1 : 1;
    memory.set(session, LOST, `${now} ${times}`);
    this.note(`GPU lost after ${Math.round(performance.now())} ms, ${times} in a row`);
    // Now it is known why, and that will not be drawn again so soon.
    const { isBlamed } = this.stage;
    if (isBlamed) memory.set(local, LOSSES, JSON.stringify(afterLoss(known(), now, navigator.userAgent)));
    cover();
    if (times >= TOO_OFTEN) return this.giveUp();
    let waited = 0;
    const look = setInterval(() => {
      if (this.stage.isAlive) {
        clearInterval(look);
        uncover();
        if (!isBlamed) this.onBack();
      } else if (!document.hidden && (waited += LOOK) >= (this.stage.isComing ? LONG : PATIENCE)) {
        clearInterval(look);
        location.reload();
      }
    }, LOOK);
  }

  /** Once more would only be the same again. */
  private giveUp(): void {
    this.show({
      title: "The graphics card keeps failing", button: "Try again", details: this.report(),
      text: "It was reset several times. A newer graphics driver or another browser may help.",
      onPress: () => {
        memory.remove(session, LOST);
        location.reload();
      },
    });
  }

  private report(): string {
    const { stage: { gpu, failures } } = this;
    return [`GPU: ${gpu || "unknown"}`, `Browser: ${navigator.userAgent}`, `Window: ${innerWidth} x ${innerHeight} at ${devicePixelRatio}`, ...this.told, ...failures].join("\n");
  }

  private show({ title, text, button, onPress, details }: Notice): void {
    this.hide();
    const box = (this.box = document.createElement("section")), add = (name: string, says: string, parent: HTMLElement = box) => {
      const node = document.createElement(name);
      node.textContent = says;
      parent.append(node);
      return node;
    };
    box.id = "trouble";
    box.setAttribute("role", "alert");
    add("h2", title);
    if (text) add("p", text);
    if (button) add("button", button).onclick = () => onPress?.();
    if (details) {
      const more = document.createElement("details");
      box.append(more);
      add("summary", "What to send us", more);
      add("pre", details, more);
    }
    document.body.append(box);
  }
}
