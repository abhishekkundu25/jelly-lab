import type { Vec3 } from "../core/types";
import { Box3, clamp, Quaternion, Vector3 } from "../core/vector";
import { ball } from "./forms";
import type { List, Shape } from "./gl";
import { jellyShape } from "./jellyShape";

const CAPACITY = 260;
/** Surface kind that only the shaders know. See DROP in jelly.frag.glsl. */
const DROP = 3;
const GRAVITY = 24;
const TABLE_RADIUS = 9;

/** Drops flatten in a tenth of a second once they land. */
const FLATTENING = 9;
/** Crumbs lie still when a bounce leaves them slower than this, squared. */
const SLOW = 0.12;
/** Crumbs fly back a little faster than the jelly, so that none lies about when it is whole again. */
const REWIND_SPEED = 1.1;

/** Free fall from one bounce to the next. */
interface Flight {
  start: number;
  position: Vector3;
  velocity: Vector3;
  rotation: Quaternion;
  spin: Vector3;
}

/** The whole path is known at birth, so any moment of it can be shown. */
interface Particle {
  liquid: boolean;
  radius: number;
  birth: number;
  flights: Flight[];
  /** When the last flight ended. */
  landed: number;
  /** From here on nothing changes. */
  rest: number;
  /** The moment its vertices show, -1 when it is hidden. */
  shown: number;
  /** Where it is at that moment. */
  place: Vector3;
}

/** Crumbs and juice drops. They share one mesh that is shaded like any other jelly. */
export class Debris {
  readonly shape: Shape;
  private readonly particles: Particle[] = [];
  /** Places on a ball around 0, which are the directions that they face as well. */
  private readonly ball: Float32Array;
  private readonly position: List;
  private readonly normal: List;
  private readonly code: List;
  private readonly stride: number;
  private readonly rough: Float32Array;
  private next = 0;
  private clock = 0;
  /** The furthest moment that has happened, ahead of the clock while time is turned back. */
  private latest = 0;
  private rewound = false;
  /** Set when anything shows that did not before, or shows somewhere else. */
  changed = false;
  /** No crumb or drop that shows is higher than this. */
  top = 0;
  /** Holds every crumb and drop that shows. */
  readonly bounds = new Box3();

  constructor() {
    const { position: round, index: ballIndex } = ball(3);
    this.ball = round;
    this.stride = round.length / 3;
    this.rough = new Float32Array(this.stride);
    for (let v = 0; v < this.stride; v++) {
      const [x, y, z] = [round[3 * v]!, round[3 * v + 1]!, round[3 * v + 2]!];
      this.rough[v] = 1 + 0.2 * Math.sin(3.1 * x + 1.3) * Math.sin(2.7 * y + 0.4) + 0.14 * Math.sin(4.3 * z + 2.1 * x);
    }
    const indices = new Uint32Array(ballIndex.length * CAPACITY);
    const count = this.stride * CAPACITY;
    const rest = new Float32Array(3 * count);
    for (let p = 0; p < CAPACITY; p++) {
      for (let i = 0; i < ballIndex.length; i++) indices[p * ballIndex.length + i] = ballIndex[i]! + p * this.stride;
      for (let v = 0; v < 3 * this.stride; v++) rest[3 * p * this.stride + v] = round[v]! * 0.05 + ((p * 7.31 + v % 3) % 13);
      this.particles.push({ liquid: false, radius: 0, birth: Infinity, flights: [], landed: 0, rest: 0, shown: -1, place: new Vector3() });
    }
    ({ shape: this.shape, position: this.position, normal: this.normal, code: this.code } = jellyShape(
      new Float32Array(3 * count), new Float32Array(3 * count).fill(0.577), rest, new Float32Array(count), new Float32Array(count).fill(1), indices));
    this.shape.isShown = false;
  }

  spawn(point: Vec3, direction: Vec3, amount: number, flavour: number): void {
    const count = Math.min(Math.round(8 + 34 * amount), 80);
    const push = new Vector3(...direction).normalize();
    for (let i = 0; i < count; i++) {
      const liquid = Math.random() < 0.62;
      const size = Math.random() ** 2.5;
      const radius = liquid ? 0.012 + 0.03 * size : 0.02 + 0.065 * size;
      const spray = anyDirection();
      const position = new Vector3(...point).addScaledVector(spray, 0.08 * Math.random());
      position.y = Math.max(position.y, radius);
      const velocity = push.clone().multiplyScalar(1 + 3.5 * Math.random() * (0.4 + amount))
        .addScaledVector(spray, 1.2 + 1.6 * Math.random() * (0.5 + amount));
      velocity.y = Math.abs(velocity.y) * 0.8 + 1.5 * Math.random();
      const spin = anyDirection().multiplyScalar(14 * Math.random());
      const first = { start: this.clock, position, velocity, rotation: anyTurn(), spin };
      this.particles[this.next] = { liquid, radius, birth: this.clock, shown: -1, place: new Vector3(), ...plan(first, radius, liquid) };
      this.code.array.fill(1 + flavour * 4 + DROP, this.next * this.stride, (this.next + 1) * this.stride);
      this.next = (this.next + 1) % CAPACITY;
    }
    this.code.change();
  }

  clear(): void {
    for (const particle of this.particles) particle.birth = Infinity;
    this.show();
  }

  /** Turns the crumbs back, or forwards again up to where they were when `seconds` is negative. */
  rewind(seconds: number): void {
    this.rewound = true;
    this.clock = clamp(this.clock - seconds * REWIND_SPEED, 0, this.latest);
  }

  /** Call once per picture. The clock stands still with everything else, because rewinding skips such times too. */
  update(dt: number, jellyMoves: boolean): void {
    if (!this.rewound) {
      if (this.clock < this.latest) {
        for (const particle of this.particles) if (particle.birth > this.clock) particle.birth = Infinity;
      }
      if (jellyMoves || this.particles.some((p) => p.birth <= this.clock && p.rest > this.clock)) this.clock += dt;
      this.latest = this.clock;
    }
    this.rewound = false;
    this.show();
  }

  private show(): void {
    let changed = false;
    let any = false;
    this.top = 0;
    this.bounds.makeEmpty();
    this.particles.forEach((particle, index) => {
      const moment = particle.birth > this.clock ? -1 : Math.min(this.clock, particle.rest);
      if (moment >= 0) {
        any = true;
        this.top = Math.max(this.top, highest(particle));
        if (moment !== particle.shown) this.write(particle, index, moment);
        // Drops stretch to less than twice their size.
        const { min, max } = this.bounds, { place, radius } = particle;
        min.min(corner.set(place.x - 2 * radius, place.y - 2 * radius, place.z - 2 * radius));
        max.max(corner.set(place.x + 2 * radius, place.y + 2 * radius, place.z + 2 * radius));
      }
      if (moment === particle.shown) return;
      particle.shown = moment;
      changed = true;
      if (moment < 0) this.position.array.fill(0, 3 * index * this.stride, 3 * (index + 1) * this.stride);
    });
    this.shape.isShown = any;
    if (!changed) return;
    this.changed = true;
    this.position.change();
    this.normal.change();
  }

  private write(particle: Particle, index: number, moment: number): void {
    const { landed, radius, liquid } = particle;
    const positions = this.position.array as Float32Array;
    const normals = this.normal.array as Float32Array;
    const { position, velocity, rotation } = whereabouts(particle, moment);
    particle.place.copy(position);
    const flat = liquid && moment >= landed ? Math.min(1, (moment - landed) * FLATTENING) : 0;
    const wide = radius * (1 + 0.55 * flat);
    const tall = radius * (1 - 0.35 * flat);
    const p = new Vector3();
    const n = new Vector3();
    const speed = velocity.length();
    const heading = velocity.clone().divideScalar(Math.max(speed, 1e-6));
    const stretch = Math.min(speed * 0.09, 0.8);
    for (let v = 0; v < this.stride; v++) {
      n.copy(p.fromArray(this.ball, 3 * v));
      if (!liquid) {
        p.multiplyScalar(radius * this.rough[v]!).applyQuaternion(rotation);
        n.applyQuaternion(rotation);
      } else if (flat > 0) {
        p.set(p.x * wide, Math.max(p.y, 0) * tall, p.z * wide);
        n.set(n.x / wide, n.y / tall, n.z / wide).normalize();
        p.y -= position.y * flat;
      } else {
        p.addScaledVector(heading, stretch * p.dot(heading)).multiplyScalar(radius);
      }
      p.add(position);
      if (!liquid) p.y = Math.max(p.y, 0);
      p.writeTo(positions, 3 * (index * this.stride + v));
      n.writeTo(normals, 3 * (index * this.stride + v));
    }
  }
}

const corner = new Vector3();

function anyDirection(): Vector3 {
  const angle = Math.random() * Math.PI * 2, up = Math.random() * 2 - 1, wide = Math.sqrt(1 - up * up);
  return new Vector3(wide * Math.cos(angle), up, wide * Math.sin(angle));
}

function anyTurn(): Quaternion {
  const a = 2 * Math.PI * Math.random(), b = 2 * Math.PI * Math.random(), share = Math.random(), r = Math.sqrt(1 - share), s = Math.sqrt(share);
  return new Quaternion(r * Math.sin(a), r * Math.cos(a), s * Math.sin(b), s * Math.cos(b));
}

function whereabouts({ flights, landed }: Particle, moment: number): Pick<Flight, "position" | "velocity" | "rotation"> {
  const flight = flights.findLast((f) => f.start <= moment) ?? flights[0]!;
  return fly(flight, Math.min(moment, landed) - flight.start);
}

/** The top of its first flight, which is the highest. A crumb is at most 1.4 times its radius across. */
function highest({ flights, radius }: Particle): number {
  const { position, velocity } = flights[0]!;
  return position.y + velocity.y ** 2 / (2 * GRAVITY) + 2 * radius;
}

function fly({ position, velocity, rotation, spin }: Flight, t: number): Pick<Flight, "position" | "velocity" | "rotation"> {
  const speed = spin.length();
  const turn = new Quaternion().setFromAxisAngle(spin.clone().divideScalar(Math.max(speed, 1e-6)), speed * t);
  return {
    position: position.clone().addScaledVector(velocity, t).setY(position.y + velocity.y * t - 0.5 * GRAVITY * t * t),
    velocity: velocity.clone().setY(velocity.y - GRAVITY * t),
    rotation: turn.multiply(rotation),
  };
}

function plan(first: Flight, radius: number, liquid: boolean): Pick<Particle, "flights" | "landed" | "rest"> {
  const flights = [first];
  for (;;) {
    const flight = flights.at(-1)!;
    const { position, velocity } = flight;
    const until = (floor: number) => (velocity.y + Math.sqrt(Math.max(velocity.y ** 2 + 2 * GRAVITY * (position.y - floor), 0))) / GRAVITY;
    const landed = flight.start + until(radius * 0.8);
    const now = fly(flight, landed - flight.start);
    if (Math.hypot(now.position.x, now.position.z) > TABLE_RADIUS) {
      const gone = flight.start + until(-4);
      return { flights, landed: gone, rest: gone };
    }
    if (liquid) return { flights, landed, rest: landed + 1 / FLATTENING };
    now.velocity.set(now.velocity.x * 0.55, Math.abs(now.velocity.y) * 0.32, now.velocity.z * 0.55);
    if (now.velocity.lengthSq() < SLOW) return { flights, landed, rest: landed };
    flights.push({ start: landed, ...now, spin: flight.spin.clone().multiplyScalar(0.5) });
  }
}
