import { describe, expect, test } from "vitest";
import { Camera } from "../src/core/camera.ts";
import { Box3, clamp, Matrix3, Matrix4, Quaternion, Ray, smoothstep, Vector3 } from "../src/core/vector.ts";

const close = (a: Iterable<number>, b: Iterable<number>) => [...a].forEach((v, i) => expect(v).toBeCloseTo([...b][i]!, 10));

describe("vectors", () => {
  test("a turn is the same as a quaternion and as a matrix, also two of them in a row", () => {
    const a = new Quaternion().setFromAxisAngle(new Vector3(1, 2, 3).normalize(), 0.7), b = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -1.3), at = new Vector3(4, 5, 6);
    const both = new Quaternion().copy(a).multiply(b), whole = new Matrix4().multiplyMatrices(new Matrix4().compose(new Vector3(), a), new Matrix4().compose(new Vector3(), b));
    close(at.clone().applyQuaternion(both), at.clone().applyQuaternion(b).applyQuaternion(a));
    close(at.clone().applyMatrix4(whole), at.clone().applyQuaternion(both));
    close(at.clone().applyMatrix4(new Matrix4().compose(new Vector3(1, 1, 1), a)), at.clone().applyQuaternion(a).add(new Vector3(1, 1, 1)));
  });

  test("a matrix undoes what its inverse does", () => {
    const m = new Matrix3().set(1, 2, 3, 0, 1, 4, 5, 6, 0), at = new Vector3(1, -2, 3);
    close(at.clone().applyMatrix3(m).applyMatrix3(m.clone().invert()), at);
    expect(m.clone().transpose().transpose().equals(m)).toBe(true);
  });

  test("a vector without a length stays as it is", () => {
    expect(new Vector3().normalize().equals(new Vector3())).toBe(true);
    expect(new Vector3(3, 0, 4).clampLength(0, 1).length()).toBeCloseTo(1, 12);
  });

  test("a box that holds nothing is empty", () => {
    expect(new Box3().isEmpty()).toBe(true);
    const box = new Box3().setFromArray([0, 0, 0, 1, 2, 3]);
    expect([...box.getCenter(new Vector3())]).toEqual([0.5, 1, 1.5]);
    expect(box.containsPoint(new Vector3(1, 1, 1))).toBe(true);
    expect(box.containsPoint(new Vector3(1.1, 1, 1))).toBe(false);
  });

  test("numbers stay within their borders", () => {
    expect([clamp(5, 0, 1), clamp(-5, 0, 1), smoothstep(5, 0, 1), smoothstep(-5, 0, 1), smoothstep(0.5, 0, 1)]).toEqual([1, 0, 1, 0, 0.5]);
  });

  test("a ray meets a plane in front of it and none behind it", () => {
    const ray = new Ray(new Vector3(0, 2, 0), new Vector3(0, -1, 0)), up = new Vector3(0, 1, 0);
    expect([...ray.meet(up, new Vector3(5, 1, 5))!]).toEqual([0, 1, 0]);
    expect(ray.meet(up, new Vector3(0, 3, 0))).toBeNull();
    expect(ray.distanceToPoint(new Vector3(3, 0, 4))).toBe(5);
    expect(ray.distanceToPoint(new Vector3(0, 5, 0))).toBe(3);
  });
});

test("the camera has in the middle what it looks at, right to the right and above above", () => {
  const camera = new Camera(28, 1.6, 0.1, 100);
  camera.position.set(1, 3, 6);
  camera.lookAt(0, 0.5, -1);
  const { x, y, z } = camera.project(new Vector3(0, 0.5, -1));
  close([x, y], [0, 0]);
  expect(Math.abs(z)).toBeLessThan(1);
  expect(camera.project(new Vector3(0, 0.5, -1).add(camera.right)).x).toBeGreaterThan(0);
  expect(camera.project(new Vector3(0, 1.5, -1)).y).toBeGreaterThan(0);
  // The edge of the picture.
  const { position, forward, up, right, tangent, aspect } = camera;
  close([...camera.project(position.clone().add(forward).addScaledVector(up, tangent).addScaledVector(right, tangent * aspect))].slice(0, 2), [1, 1]);
});
