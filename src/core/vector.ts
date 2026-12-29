// Vectors, matrices and boxes. Most methods change what they are called on and return it, so that they can be written in a row.

export const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
export const lerp = (from: number, to: number, share: number): number => (1 - share) * from + share * to;
/** From 0 at `from` to 1 at `to`, level at both ends. */
export function smoothstep(value: number, from: number, to: number): number {
  if (value <= from) return 0;
  if (value >= to) return 1;
  const x = (value - from) / (to - from);
  return x * x * (3 - 2 * x);
}

// The numbers of these are fields that begin as numbers. If the constructor declared them as its parameters, they would be there
// before they had a value, and an engine would then keep each number in an object of its own. Crumbs took three times as long.
export class Vector3 {
  x = 0;
  y = 0;
  z = 0;
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  setY(y: number): this {
    this.y = y;
    return this;
  }
  copy(v: Vector3): this {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }
  clone(): Vector3 {
    return new Vector3(this.x, this.y, this.z);
  }
  fromArray(list: ArrayLike<number>, at = 0): this {
    this.x = list[at]!;
    this.y = list[at + 1]!;
    this.z = list[at + 2]!;
    return this;
  }
  /** Apart from `toArray`, since crumbs write thousands of these in a picture, and that is only fast where all lists are alike. */
  writeTo(list: Float32Array | Float64Array, at: number): void {
    list[at] = this.x;
    list[at + 1] = this.y;
    list[at + 2] = this.z;
  }
  toArray(): [x: number, y: number, z: number] {
    return [this.x, this.y, this.z];
  }
  *[Symbol.iterator](): Iterator<number> {
    yield this.x;
    yield this.y;
    yield this.z;
  }
  getComponent(axis: number): number {
    return axis === 0 ? this.x : axis === 1 ? this.y : this.z;
  }

  add(v: Vector3): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }
  sub(v: Vector3): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }
  addScaledVector(v: Vector3, by: number): this {
    this.x += v.x * by;
    this.y += v.y * by;
    this.z += v.z * by;
    return this;
  }
  multiplyScalar(by: number): this {
    this.x *= by;
    this.y *= by;
    this.z *= by;
    return this;
  }
  divideScalar(by: number): this {
    return this.multiplyScalar(1 / by);
  }
  negate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }
  lerp(v: Vector3, share: number): this {
    this.x += (v.x - this.x) * share;
    this.y += (v.y - this.y) * share;
    this.z += (v.z - this.z) * share;
    return this;
  }
  min(v: Vector3): this {
    this.x = Math.min(this.x, v.x);
    this.y = Math.min(this.y, v.y);
    this.z = Math.min(this.z, v.z);
    return this;
  }
  max(v: Vector3): this {
    this.x = Math.max(this.x, v.x);
    this.y = Math.max(this.y, v.y);
    this.z = Math.max(this.z, v.z);
    return this;
  }

  dot(v: Vector3): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }
  cross(v: Vector3): this {
    return this.crossVectors(this, v);
  }
  crossVectors(a: Vector3, b: Vector3): this {
    const ax = a.x, ay = a.y, az = a.z, bx = b.x, by = b.y, bz = b.z;
    this.x = ay * bz - az * by;
    this.y = az * bx - ax * bz;
    this.z = ax * by - ay * bx;
    return this;
  }
  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
  }
  distanceTo(v: Vector3): number {
    const x = this.x - v.x, y = this.y - v.y, z = this.z - v.z;
    return Math.sqrt(x * x + y * y + z * z);
  }
  /** Makes it 1 long, unless it is nothing. */
  normalize(): this {
    return this.divideScalar(this.length() || 1);
  }
  setLength(length: number): this {
    return this.normalize().multiplyScalar(length);
  }
  clampLength(low: number, high: number): this {
    const length = this.length();
    return this.divideScalar(length || 1).multiplyScalar(clamp(length, low, high));
  }
  equals(v: Vector3): boolean {
    return this.x === v.x && this.y === v.y && this.z === v.z;
  }

  applyMatrix3({ elements: m }: Matrix3): this {
    const x = this.x, y = this.y, z = this.z;
    this.x = m[0]! * x + m[3]! * y + m[6]! * z;
    this.y = m[1]! * x + m[4]! * y + m[7]! * z;
    this.z = m[2]! * x + m[5]! * y + m[8]! * z;
    return this;
  }
  applyQuaternion(q: Quaternion): this {
    const x = this.x, y = this.y, z = this.z, qx = q.x, qy = q.y, qz = q.z, qw = q.w;
    const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
    this.x = x + qw * tx + qy * tz - qz * ty;
    this.y = y + qw * ty + qz * tx - qx * tz;
    this.z = z + qw * tz + qx * ty - qy * tx;
    return this;
  }
  /** As a place, with the division of a projection. */
  applyMatrix4({ elements: m }: Matrix4): this {
    const x = this.x, y = this.y, z = this.z, w = 1 / (m[3]! * x + m[7]! * y + m[11]! * z + m[15]!);
    this.x = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) * w;
    this.y = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) * w;
    this.z = (m[2]! * x + m[6]! * y + m[10]! * z + m[14]!) * w;
    return this;
  }
}

export class Vector2 {
  x = 0;
  y = 0;
  constructor(x = 0, y = 0) {
    this.set(x, y);
  }

  set(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }
  copy({ x, y }: Vector2): this {
    return this.set(x, y);
  }
  multiplyScalar(by: number): this {
    return this.set(this.x * by, this.y * by);
  }
  ceil(): this {
    return this.set(Math.ceil(this.x), Math.ceil(this.y));
  }
  equals({ x, y }: Vector2): boolean {
    return this.x === x && this.y === y;
  }
}

/** Four numbers. As an area they are its left lower corner, its width and its height. */
export class Vector4 {
  x = 0;
  y = 0;
  z = 0;
  w = 0;
  constructor(x = 0, y = 0, z = 0, w = 0) {
    this.set(x, y, z, w);
  }

  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }
  applyMatrix4({ elements: m }: Matrix4): this {
    const { x, y, z, w } = this;
    return this.set(m[0]! * x + m[4]! * y + m[8]! * z + m[12]! * w, m[1]! * x + m[5]! * y + m[9]! * z + m[13]! * w, m[2]! * x + m[6]! * y + m[10]! * z + m[14]! * w, m[3]! * x + m[7]! * y + m[11]! * z + m[15]! * w);
  }
}

/** Column by column, as on the graphics chip. */
export class Matrix3 {
  readonly elements = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  /** Row by row. */
  set(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number): this {
    return this.fromArray([a, d, g, b, e, h, c, f, i]);
  }
  copy({ elements }: Matrix3): this {
    return this.fromArray(elements);
  }
  clone(): Matrix3 {
    return new Matrix3().copy(this);
  }
  fromArray(list: ArrayLike<number>, at = 0): this {
    for (let i = 0; i < 9; i++) this.elements[i] = list[at + i]!;
    return this;
  }
  multiplyMatrices({ elements: a }: Matrix3, { elements: b }: Matrix3): this {
    const [a0, a1, a2, a3, a4, a5, a6, a7, a8] = a as Nine, [b0, b1, b2, b3, b4, b5, b6, b7, b8] = b as Nine, m = this.elements;
    m[0] = a0 * b0 + a3 * b1 + a6 * b2;
    m[1] = a1 * b0 + a4 * b1 + a7 * b2;
    m[2] = a2 * b0 + a5 * b1 + a8 * b2;
    m[3] = a0 * b3 + a3 * b4 + a6 * b5;
    m[4] = a1 * b3 + a4 * b4 + a7 * b5;
    m[5] = a2 * b3 + a5 * b4 + a8 * b5;
    m[6] = a0 * b6 + a3 * b7 + a6 * b8;
    m[7] = a1 * b6 + a4 * b7 + a7 * b8;
    m[8] = a2 * b6 + a5 * b7 + a8 * b8;
    return this;
  }
  multiply(other: Matrix3): this {
    return this.multiplyMatrices(this, other);
  }
  premultiply(other: Matrix3): this {
    return this.multiplyMatrices(other, this);
  }
  multiplyScalar(by: number): this {
    for (let i = 0; i < 9; i++) this.elements[i]! *= by;
    return this;
  }
  /** All zeros where there is no way back. */
  invert(): this {
    const [n11, n21, n31, n12, n22, n32, n13, n23, n33] = this.elements as Nine;
    const t11 = n33 * n22 - n32 * n23, t12 = n32 * n13 - n33 * n12, t13 = n23 * n12 - n22 * n13, whole = n11 * t11 + n21 * t12 + n31 * t13;
    const by = whole === 0 ? 0 : 1 / whole;
    return this.fromArray([
      t11 * by, (n31 * n23 - n33 * n21) * by, (n32 * n21 - n31 * n22) * by,
      t12 * by, (n33 * n11 - n31 * n13) * by, (n31 * n12 - n32 * n11) * by,
      t13 * by, (n21 * n13 - n23 * n11) * by, (n22 * n11 - n21 * n12) * by,
    ]);
  }
  transpose(): this {
    const [a, b, c, d, e, f, g, h, i] = this.elements as Nine;
    return this.fromArray([a, d, g, b, e, h, c, f, i]);
  }
  equals({ elements }: Matrix3): boolean {
    return this.elements.every((v, i) => v === elements[i]);
  }
}
type Nine = [number, number, number, number, number, number, number, number, number];

/** Column by column too. */
export class Matrix4 {
  readonly elements = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  /** Of columns. */
  set(...elements: number[]): this {
    for (let i = 0; i < 16; i++) this.elements[i] = elements[i]!;
    return this;
  }
  fromArray(list: ArrayLike<number>, at = 0): this {
    for (let i = 0; i < 16; i++) this.elements[i] = list[at + i]!;
    return this;
  }
  multiplyMatrices({ elements: a }: Matrix4, { elements: b }: Matrix4): this {
    const out: number[] = [];
    for (let i = 0; i < 16; i++) {
      const row = i & 3, column = i - row;
      out.push(a[row]! * b[column]! + a[row + 4]! * b[column + 1]! + a[row + 8]! * b[column + 2]! + a[row + 12]! * b[column + 3]!);
    }
    return this.fromArray(out);
  }
  /** Turns, and then moves to a place. */
  compose({ x: px, y: py, z: pz }: Vector3, { x, y, z, w }: Quaternion): this {
    return this.set(
      1 - (y * (y + y) + z * (z + z)), x * (y + y) + w * (z + z), x * (z + z) - w * (y + y), 0,
      x * (y + y) - w * (z + z), 1 - (x * (x + x) + z * (z + z)), y * (z + z) + w * (x + x), 0,
      x * (z + z) + w * (y + y), y * (z + z) - w * (x + x), 1 - (x * (x + x) + y * (y + y)), 0,
      px, py, pz, 1,
    );
  }
}

/** A turn. */
export class Quaternion {
  x = 0;
  y = 0;
  z = 0;
  w = 1;
  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.set(x, y, z, w);
  }

  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }
  copy({ x, y, z, w }: Quaternion): this {
    return this.set(x, y, z, w);
  }
  /** Around an axis that is 1 long, in radians. */
  setFromAxisAngle({ x, y, z }: Vector3, angle: number): this {
    const s = Math.sin(angle / 2);
    return this.set(x * s, y * s, z * s, Math.cos(angle / 2));
  }
  /** Turns first like the other one, and then as it did before. */
  multiply({ x: bx, y: by, z: bz, w: bw }: Quaternion): this {
    const { x, y, z, w } = this;
    return this.set(x * bw + w * bx + y * bz - z * by, y * bw + w * by + z * bx - x * bz, z * bw + w * bz + x * by - y * bx, w * bw - x * bx - y * by - z * bz);
  }
}

/** From a point into a direction, which is 1 long. */
export class Ray {
  constructor(readonly origin: Vector3, readonly direction: Vector3) {}

  /** Where it meets the plane through a point with this normal. Null when it leads away from there. */
  meet(normal: Vector3, through: Vector3): Vector3 | null {
    const way = (through.dot(normal) - this.origin.dot(normal)) / normal.dot(this.direction);
    return way >= 0 ? this.at(way) : null;
  }
  distanceToPoint(point: Vector3): number {
    return this.at(Math.max(0, point.clone().sub(this.origin).dot(this.direction))).distanceTo(point);
  }
  private at(way: number): Vector3 {
    return this.origin.clone().addScaledVector(this.direction, way);
  }
}

export class Box3 {
  constructor(readonly min = new Vector3(Infinity, Infinity, Infinity), readonly max = new Vector3(-Infinity, -Infinity, -Infinity)) {}

  makeEmpty(): this {
    this.min.set(Infinity, Infinity, Infinity);
    this.max.set(-Infinity, -Infinity, -Infinity);
    return this;
  }
  isEmpty(): boolean {
    const { min, max } = this;
    return max.x < min.x || max.y < min.y || max.z < min.z;
  }
  copy({ min, max }: Box3): this {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }
  union({ min, max }: Box3): this {
    this.min.min(min);
    this.max.max(max);
    return this;
  }
  expandByPoint(point: Vector3): this {
    this.min.min(point);
    this.max.max(point);
    return this;
  }
  setFromArray(list: ArrayLike<number>): this {
    this.makeEmpty();
    const point = new Vector3();
    for (let i = 0; i < list.length; i += 3) this.expandByPoint(point.fromArray(list, i));
    return this;
  }
  getCenter(out: Vector3): Vector3 {
    return this.isEmpty() ? out.set(0, 0, 0) : out.copy(this.min).add(this.max).multiplyScalar(0.5);
  }
  getSize(out: Vector3): Vector3 {
    return this.isEmpty() ? out.set(0, 0, 0) : out.copy(this.max).sub(this.min);
  }
  containsPoint({ x, y, z }: Vector3): boolean {
    const { min, max } = this;
    return x >= min.x && x <= max.x && y >= min.y && y <= max.y && z >= min.z && z <= max.z;
  }
}
