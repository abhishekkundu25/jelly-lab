import type { Camera } from "../core/camera";
import { Ray, Vector3, clamp } from "../core/vector";

const TARGET_HEIGHT = 0.55;
/** How far the camera follows jelly that has moved away from the middle of the table. */
const FOLLOW = 0.75;
const MIN_PITCH = 0.12;
const MAX_PITCH = 1.05;

/** Orbit camera and the pointer rays that start from it. */
export class View {
  private readonly goal = { yaw: 0, pitch: 0.326, distance: 6.87 };
  private readonly now = { ...this.goal };
  private readonly target = new Vector3(0, TARGET_HEIGHT, 0);
  private shake = 0;

  constructor(private readonly camera: Camera, private readonly canvas: HTMLCanvasElement) {
    this.place();
  }

  get yaw(): number {
    return this.now.yaw;
  }

  orbit(dx: number, dy: number): void {
    this.goal.yaw -= dx * 0.006;
    this.goal.pitch = clamp(this.goal.pitch + dy * 0.005, MIN_PITCH, MAX_PITCH);
  }

  /** Goes up, if need be, to look down at least this steeply. */
  tilt(pitch: number): void {
    this.goal.pitch = Math.max(this.goal.pitch, pitch);
  }

  zoom(factor: number): void {
    this.goal.distance = clamp(this.goal.distance * factor, 3.6, 12);
  }

  /** Steps back, if need be, so that things standing at the sides are in the picture. */
  widen(distance: number): void {
    this.goal.distance = Math.max(this.goal.distance, distance);
  }

  jolt(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  /** Drifts towards the jelly. Call it only while nobody is dragging, or the drag plane moves too. */
  follow(middle: Vector3, dt: number, height = TARGET_HEIGHT): void {
    const goal = new Vector3(middle.x * FOLLOW, height, middle.z * FOLLOW);
    this.target.lerp(goal, 1 - Math.exp(-1.8 * dt));
  }

  update(dt: number): void {
    const ease = 1 - Math.exp(-14 * dt);
    this.now.yaw += (this.goal.yaw - this.now.yaw) * ease;
    this.now.pitch += (this.goal.pitch - this.now.pitch) * ease;
    this.now.distance += (this.goal.distance - this.now.distance) * ease;
    this.shake *= Math.exp(-11 * dt);
    this.place();
  }

  private place(): void {
    const { yaw, pitch, distance } = this.now;
    this.camera.position
      .set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
      .multiplyScalar(distance)
      .add(this.target);
    this.camera.position.y += this.shake * Math.sin(performance.now() * 0.06);
    const { x, y, z } = this.target;
    this.camera.lookAt(x, y, z);
  }

  ray(x: number, y: number): Ray {
    // At a lower quality the canvas is enlarged from its lower left corner and reaches out of the page.
    const { left, bottom } = this.canvas.getBoundingClientRect(), { clientWidth, clientHeight } = this.canvas;
    const across = ((x - left) / clientWidth) * 2 - 1, high = ((bottom - y) / clientHeight) * 2 - 1;
    const { position, forward, right, up, tangent, aspect } = this.camera;
    return new Ray(position.clone(), forward.clone().addScaledVector(right, across * tangent * aspect).addScaledVector(up, high * tangent).normalize());
  }

  /** Where a world point is on the page. */
  pixel(point: Vector3): { x: number; y: number } {
    const { left, bottom } = this.canvas.getBoundingClientRect(), { clientWidth, clientHeight } = this.canvas;
    const { x, y } = this.camera.project(point);
    return { x: left + ((x + 1) / 2) * clientWidth, y: bottom - ((y + 1) / 2) * clientHeight };
  }

  /** The pointer on the plane that faces the camera and goes through `through`. */
  onFacingPlane(x: number, y: number, through: Vector3): Vector3 {
    return this.ray(x, y).meet(this.camera.forward, through) ?? through.clone();
  }

  /** The pointer on the horizontal plane at `height`, or null above the horizon or off the table. */
  onLevel(x: number, y: number, height: number): Vector3 | null {
    const point = this.ray(x, y).meet(new Vector3(0, 1, 0), new Vector3(0, height, 0));
    return point && Math.hypot(point.x, point.z) < 7 ? point : null;
  }

  forward(): Vector3 {
    return this.camera.forward.clone();
  }

  /** Stereo position of a world point, -1 to 1. */
  pan(point: Vector3): number {
    return clamp(this.camera.project(point).x, -1, 1) * 0.6;
  }
}
