import { Matrix4, Vector3 } from "./vector";

/** The eye that looks at the table. */
export class Camera {
  readonly position = new Vector3();
  readonly right = new Vector3(1, 0, 0);
  readonly up = new Vector3(0, 1, 0);
  readonly forward = new Vector3(0, 0, -1);
  /** From places in the world to those seen from the eye, and from there into the picture. */
  readonly view = new Matrix4();
  readonly projection = new Matrix4();
  /** Half of the height that is in the picture at a distance of 1, and the width of the picture by its height. */
  tangent = 1;
  aspect = 1;

  /** `angle` is how much of the height is in the picture, in degrees. */
  constructor(angle: number, aspect: number, readonly near: number, readonly far: number) {
    this.frame(Math.tan((angle * Math.PI) / 360), aspect);
  }

  frame(tangent: number, aspect: number): void {
    const { near, far } = this, deep = far - near;
    Object.assign(this, { tangent, aspect });
    this.projection.set(1 / (tangent * aspect), 0, 0, 0, 0, 1 / tangent, 0, 0, 0, 0, -(far + near) / deep, -1, 0, 0, (-2 * far * near) / deep, 0);
  }

  /** Call it after every change of the position. */
  lookAt(x: number, y: number, z: number): void {
    const { position: eye, right: r, up: u, forward: f } = this;
    f.set(x, y, z).sub(eye).normalize();
    r.crossVectors(f, UP).normalize();
    u.crossVectors(r, f);
    this.view.set(r.x, u.x, -f.x, 0, r.y, u.y, -f.y, 0, r.z, u.z, -f.z, 0, -r.dot(eye), -u.dot(eye), f.dot(eye), 1);
  }

  /** Where a place is in the picture: from -1 at the left and at the bottom to 1. */
  project(place: Vector3): Vector3 {
    return place.clone().applyMatrix4(this.view).applyMatrix4(this.projection);
  }
}
const UP = new Vector3(0, 1, 0);
