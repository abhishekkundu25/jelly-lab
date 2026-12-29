import { Quaternion, Vector3 } from "../core/vector";
import type { Box3, Matrix4 } from "../core/vector";
import type { Vec3 } from "../core/types";
import { arc, bow, capsule, lathe, sheet, tube, type Form, type Spot } from "./forms";
import { BYTES, COLOURS, Texture } from "./gl";
import { Grinder, type GrinderVisual } from "./grinder";
import { Things } from "./things";

export type ToolVisual =
  | { type: "none" }
  | { type: "hammer"; position: Vec3; swing: number }
  | { type: "spatula"; position: Vec3; yaw: number };

const X = new Vector3(1, 0, 0), UP = new Vector3(0, 1, 0);

function woodTexture(light: string, dark: string): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 1024;
  const context = canvas.getContext("2d")!;
  context.fillStyle = light;
  context.fillRect(0, 0, 256, 1024);
  context.strokeStyle = dark;
  for (let i = 0; i < 150; i++) {
    const x = Math.random() * 256;
    const bend = 10 * (Math.random() - 0.5);
    context.globalAlpha = 0.05 + 0.16 * Math.random();
    context.lineWidth = 0.6 + 2.4 * Math.random();
    context.beginPath();
    context.moveTo(x, -10);
    context.bezierCurveTo(x + bend, 340, x - bend, 680, x + bend * 0.5, 1034);
    context.stroke();
  }
  return new Texture(256, 1024, { format: COLOURS, filter: "copies", repeats: true, reads: 8 }).fill(canvas);
}

function brushedTexture(): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#a6a6a6";
  context.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const shade = 110 + 130 * Math.random();
    context.fillStyle = `rgba(${shade},${shade},${shade},0.22)`;
    context.fillRect(Math.random() * 512, 0, 0.6 + Math.random(), 512);
  }
  return new Texture(512, 512, { format: BYTES, filter: "copies", repeats: true, reads: 8 }).fill(canvas);
}

/** Tapered bar with rounded cross-section, along +y from 0 to `length`. */
function grip(length: number, width: number, depth: number, swell: number): Form {
  return capsule(0.5, 1, 14, 32, 24).bend(([x, y, z]) => {
    const t = (y + 1) / 2;
    const cap = Math.min(1, Math.min(t, 1 - t) * 11);
    const r = Math.hypot(x, z) || 1;
    const round = Math.sqrt(1 - (1 - cap) ** 2);
    const shape = round * (1 + swell * Math.sin(Math.PI * t) - 0.12 * t);
    return [(x / r) * 0.5 * width * shape * (r > 1e-3 ? 1 : 0), t * length, (z / r) * 0.5 * depth * shape * (r > 1e-3 ? 1 : 0)];
  }).smooth();
}

function plate(): Form {
  const w = 0.42, l = 0.62, r = 0.12, STEPS = 16;
  const outline: Spot[] = [
    [-w + r, l], ...bow([w - r, l], [w, l], [w, l - r], STEPS), ...bow([w * 0.86, -l + 0.2], [w * 0.8, -l], [0.14, -l - 0.05], STEPS),
    ...bow([-0.14, -l - 0.05], [-w * 0.8, -l], [-w * 0.86, -l + 0.2], STEPS), ...bow([-w, l - r], [-w, l], [-w + r, l], STEPS),
  ];
  const slots = [-0.17, 0, 0.17].map((x) => [...arc(x, 0.3, 0.032, 0, Math.PI, 2 * STEPS), ...arc(x, -0.25, 0.032, Math.PI, 2 * Math.PI, 2 * STEPS)]);
  const form = sheet(outline, slots, { depth: 0.012, bevel: { size: 0.006, depth: 0.004, steps: 2, inset: 0 } }).turn(0, -Math.PI / 2), { position, normal } = form;
  // Slightly dished, so that it mirrors a gradient and not one flat tone.
  for (let i = 0; i < normal.length; i += 3)
    if (normal[i + 1]! >= 0.9) new Vector3(position[i]! * -0.5, 1, position[i + 2]! * -0.45).normalize().writeTo(normal, i);
  return form;
}

export class Tools {
  readonly things: Things;
  readonly grinder: Grinder;
  private readonly hammer;
  private readonly spatula;

  /** `modelMatrix` is where the thing is that is being drawn, for all shaders that ask. */
  constructor(modelMatrix: { value: Matrix4 }) {
    const things = (this.things = new Things(modelMatrix));
    this.grinder = new Grinder(things);
    const hammer = (this.hammer = things.group()), spatula = (this.spatula = things.group());
    const beech = woodTexture("#d3a772", "#7d4d22");
    const walnut = woodTexture("#4a2e1d", "#170b05");
    const brushed = brushedTexture();
    const polished = things.stuff({ colour: 0xf0f3f5, picture: brushed, metal: 1, rough: 0.24 });
    const steel = things.stuff({ colour: 0xcfd1d3, metal: 1, rough: 0.24 });
    const dark = things.stuff({ colour: 0xffffff, picture: walnut, rough: 0.42, coat: 0.35, coatRough: 0.3 });
    const pale = things.stuff({ colour: 0xffffff, picture: beech, rough: 0.55, coat: 0.12, coatRough: 0.4 });

    things.add(lathe([[0, 0], [0.33, 0], [0.365, 0.015], [0.38, 0.05], [0.395, 0.45], [0.38, 0.85], [0.365, 0.885], [0.33, 0.9], [0, 0.9]], 56), pale, hammer);
    things.add(grip(3.4, 0.2, 0.16, 0.15).turn(0, Math.PI / 2).move(0, 0.45, -0.46), pale, hammer);

    things.add(plate(), polished, spatula);
    const neck = [new Vector3(0, 0.012, 0.55), new Vector3(0, 0.03, 0.8), new Vector3(0, 0.3, 1.08), new Vector3(0, 0.75, 1.5)];
    things.add(tube(neck, false, 32, 0.035, 12), steel, spatula);
    things.add(grip(1.9, 0.2, 0.15, 0.12).turn(0, 0.82).move(0, 0.7, 1.45), dark, spatula);
    this.set({ type: "none" });
  }

  /** Whether anything of all this shows. */
  get present(): boolean {
    return this.inHand || this.grinder.group.isShown;
  }

  /** Where the things that show are. */
  boxes(): Box3[] {
    return [this.hammer, this.spatula, this.grinder.group].filter(({ isShown }) => isShown).map((group) => this.things.boxOf(group));
  }

  get inHand(): boolean {
    return this.hammer.isShown || this.spatula.isShown;
  }

  set(tool: ToolVisual): void {
    this.hammer.isShown = tool.type === "hammer";
    this.spatula.isShown = tool.type === "spatula";
    if (tool.type === "hammer") {
      const lift = 1 - tool.swing;
      this.hammer.turn.setFromAxisAngle(UP, 0.65).multiply(new Quaternion().setFromAxisAngle(X, -0.95 * lift));
      this.hammer.place.set(...tool.position).addScaledVector(UP, 0.75 * lift);
    } else if (tool.type === "spatula") {
      this.spatula.place.set(...tool.position);
      this.spatula.turn.setFromAxisAngle(UP, tool.yaw);
    }
    this.things.settle();
  }

  setGrinder(visual: GrinderVisual | null, dt: number): void {
    this.grinder.set(visual, dt);
    this.things.settle();
  }

  /** Only to have every material drawn once. */
  showAll(): void {
    this.hammer.isShown = this.spatula.isShown = true;
  }
}
