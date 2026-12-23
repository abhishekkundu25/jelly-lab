import type { Stage } from "../render";

/** Milliseconds that a browser has to give the GPU back to a page that can be seen. */
const PATIENCE = 4000;
/** The same for drawing everything again, once there is one. */
const LONG = 60_000;
/** After so many milliseconds it says what is going on. */
const QUIET = 400;
/** Losing the GPU again within so many milliseconds is no accident. */
const AGAIN = 180_000;
/** Remembers across a reload when the GPU was lost, and that the picture has to be simpler. */
const LOST = "jelly-lab.lost", SIMPLE = "jelly-lab.simple";
/** Remembers for good that this browser loses the GPU over the full jelly, until there is another version of it. */
const PLAIN = "jelly-lab.plain";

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
};
const session = () => sessionStorage, local = () => localStorage;

/** Whether the full jelly was too much for this browser before. */
export const wasTooMuch = (): boolean => memory.get(local, PLAIN) === navigator.userAgent;

/** Whether somebody has asked for a simpler picture after the GPU was lost twice. */
export const wantsSimple = (): boolean => memory.get(session, SIMPLE) === "yes";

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

  constructor(private readonly stage: Stage, canvas: HTMLCanvasElement, private readonly onSecond: () => void) {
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

  private lost(): void {
    let isAgain = Date.now() - Number(memory.get(session, LOST) ?? 0) < AGAIN;
    // Now it is known why, and it does not happen again.
    if (this.stage.isPlain && !wasTooMuch()) {
      memory.set(local, PLAIN, navigator.userAgent);
      isAgain = false;
    } else memory.set(session, LOST, String(Date.now()));
    this.note(`GPU lost after ${Math.round(performance.now())} ms${isAgain ? ", again" : ""}`);
    if (isAgain) return this.giveUp();
    let waited = 0;
    const look = setInterval(() => {
      if (this.stage.isAlive) {
        clearInterval(look);
        this.hide();
        this.onSecond();
      } else if (!document.hidden && (waited += QUIET) >= (this.stage.isComing ? LONG : PATIENCE)) {
        clearInterval(look);
        location.reload();
      } else if (!this.box) this.show({ title: "The graphics card was reset", text: "One moment, the jelly comes back." });
    }, QUIET);
  }

  /** Once more would only be the same again. */
  private giveUp(): void {
    this.show({
      title: "The jelly is too much for this graphics card", button: "Try a simpler picture", details: this.report(),
      text: "It was reset twice. With fewer pixels it should hold.",
      onPress: () => {
        memory.set(session, SIMPLE, "yes");
        memory.set(session, LOST, "0");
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
