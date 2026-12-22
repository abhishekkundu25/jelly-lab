import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec3 } from "../core/types";
import { jellyGeometry } from "./jellyGeometry";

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

/** Seconds over which the liquid of one jelly runs out, and what it is made of: flying drops, and some that seep out below. */
const POURING = 0.42;
const SPILT = 72, SEEPING = 16;
/** Seconds in which a drop spreads on the table, and the share of its final radius that it has when it lands. */
const SPREADING = 1.4, SPLAT = 0.4;

/** A round spot of liquid on the table. */
export interface Drop {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Its number among the MEDIA. */
  readonly medium: number;
}

/** What a drop of spilt liquid leaves on the table. It stays when its crumb has been used again. */
interface Print extends Drop {
  /** When it was spilt, and when it landed. */
  readonly made: number;
  readonly landed: number;
}

/** Free fall from one bounce to the next. */
interface Flight {
  start: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotation: THREE.Quaternion;
  spin: THREE.Vector3;
}

/** The whole path is known at birth, so any moment of it can be shown. */
interface Particle {
  liquid: boolean;
  /** Goes into a pool when it lands. */
  spilt: boolean;
  /** When what it is part of happened. It can come later. */
  made: number;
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
  place: THREE.Vector3;
}

/** Crumbs and juice drops. They share one mesh that is shaded like any other jelly. */
export class Debris {
  readonly mesh: THREE.Mesh;
  private readonly particles: Particle[] = [];
  private readonly shape: Float32Array;
  private readonly shapeNormal: Float32Array;
  private readonly position: THREE.BufferAttribute;
  private readonly normal: THREE.BufferAttribute;
  private readonly code: THREE.BufferAttribute;
  private readonly stride: number;
  private readonly rough: Float32Array;
  private next = 0;
  private clock = 0;
  /** The furthest moment that has happened, ahead of the clock while time is turned back. */
  private latest = 0;
  private rewound = false;
  /** Set when anything shows that did not before, or shows somewhere else. */
  changed = false;
  /** Set when the pools on the table look different. */
  poolsChanged = false;
  private prints: Print[] = [];
  /** No crumb or drop that shows is higher than this. */
  top = 0;
  /** Holds every crumb and drop that shows. */
  readonly bounds = new THREE.Box3();

  constructor() {
    const ball = mergeVertices(new THREE.IcosahedronGeometry(1, 2).deleteAttribute("uv").deleteAttribute("normal"));
    this.shape = new Float32Array(ball.attributes.position!.array);
    this.stride = this.shape.length / 3;
    this.shapeNormal = this.shape.slice();
    this.rough = new Float32Array(this.stride);
    for (let v = 0; v < this.stride; v++) {
      const [x, y, z] = [this.shape[3 * v]!, this.shape[3 * v + 1]!, this.shape[3 * v + 2]!];
      this.rough[v] = 1 + 0.2 * Math.sin(3.1 * x + 1.3) * Math.sin(2.7 * y + 0.4) + 0.14 * Math.sin(4.3 * z + 2.1 * x);
    }
    const ballIndex = ball.index!.array;
    const indices = new Uint32Array(ballIndex.length * CAPACITY);
    const count = this.stride * CAPACITY;
    const rest = new Float32Array(3 * count);
    for (let p = 0; p < CAPACITY; p++) {
      for (let i = 0; i < ballIndex.length; i++) indices[p * ballIndex.length + i] = ballIndex[i]! + p * this.stride;
      for (let v = 0; v < 3 * this.stride; v++) rest[3 * p * this.stride + v] = this.shape[v]! * 0.05 + ((p * 7.31 + v % 3) % 13);
      this.particles.push({ liquid: false, spilt: false, made: 0, radius: 0, birth: Infinity, flights: [], landed: 0, rest: 0, shown: -1, place: new THREE.Vector3() });
    }
    const geometry = jellyGeometry(
      new Float32Array(3 * count), new Float32Array(3 * count).fill(0.577), rest, new Float32Array(count), new Float32Array(count).fill(1), indices);
    this.position = geometry.attributes.position as THREE.BufferAttribute;
    this.normal = geometry.attributes.normal as THREE.BufferAttribute;
    this.code = geometry.attributes.code as THREE.BufferAttribute;
    this.mesh = new THREE.Mesh(geometry);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    ball.dispose();
  }

  spawn(point: Vec3, direction: Vec3, amount: number, flavour: number): void {
    const count = Math.min(Math.round(8 + 34 * amount), 80);
    const push = new THREE.Vector3(...direction).normalize();
    for (let i = 0; i < count; i++) {
      const liquid = Math.random() < 0.62;
      const size = Math.random() ** 2.5;
      const radius = liquid ? 0.012 + 0.03 * size : 0.02 + 0.065 * size;
      const spray = new THREE.Vector3().randomDirection();
      const position = new THREE.Vector3(...point).addScaledVector(spray, 0.08 * Math.random());
      position.y = Math.max(position.y, radius);
      const velocity = push.clone().multiplyScalar(1 + 3.5 * Math.random() * (0.4 + amount))
        .addScaledVector(spray, 1.2 + 1.6 * Math.random() * (0.5 + amount));
      velocity.y = Math.abs(velocity.y) * 0.8 + 1.5 * Math.random();
      const spin = new THREE.Vector3().randomDirection().multiplyScalar(14 * Math.random());
      const first = { start: this.clock, position, velocity, rotation: new THREE.Quaternion().random(), spin };
      this.put(first, radius, liquid, false, flavour);
    }
    this.code.needsUpdate = true;
  }

  /** Liquid gushes out of an opened jelly around `centre`, `reach` wide, and stands in a pool. `force` 1 is a clean cut. */
  spill(centre: Vec3, reach: number, force: number, liquid: number): void {
    const [x, y, z] = centre;
    for (let i = 0; i < SPILT; i++) {
      const late = Math.random() ** 1.4, start = this.clock + POURING * late;
      const angle = 2 * Math.PI * Math.random(), dx = Math.cos(angle), dz = Math.sin(angle);
      const radius = 0.022 + 0.05 * Math.random() ** 1.7;
      const from = reach * (0.35 + 0.5 * Math.random()), speed = force * (0.6 + 3.2 * Math.random()) * (1 - 0.6 * late);
      const position = new THREE.Vector3(x + dx * from, Math.max(radius, y * (0.35 + 0.8 * Math.random())), z + dz * from);
      const velocity = new THREE.Vector3(dx * speed, force * (0.4 + 4.2 * Math.random() ** 2) * (1 - 0.7 * late), dz * speed);
      const { landed, flights } = this.put({ start, position, velocity, rotation: new THREE.Quaternion(), spin: new THREE.Vector3() }, radius, true, true, liquid);
      const end = fly(flights[0]!, landed - start).position;
      if (Math.hypot(end.x, end.z) < TABLE_RADIUS) this.prints.push({ x: end.x, z: end.z, radius: 0.12 + 4.2 * radius, medium: liquid, made: this.clock, landed });
    }
    for (let i = 0; i < SEEPING; i++) {
      const angle = i * 2.399963, from = 0.95 * reach * Math.sqrt((i + 0.5) / SEEPING);
      const at = { x: x + from * Math.cos(angle), z: z + from * Math.sin(angle) };
      this.prints.push({ ...at, radius: 0.42 + 0.3 * Math.random(), medium: liquid, made: this.clock, landed: this.clock + 0.12 + 0.3 * Math.random() });
    }
    this.code.needsUpdate = true;
  }

  private put(first: Flight, radius: number, liquid: boolean, spilt: boolean, medium: number): Particle {
    const { next, stride } = this;
    const particle = { liquid, spilt, radius, made: this.clock, birth: first.start, shown: -1, place: new THREE.Vector3(), ...plan(first, radius, liquid) };
    this.particles[next] = particle;
    (this.code.array as Float32Array).fill(medium * 4 + DROP, next * stride, (next + 1) * stride);
    this.next = (next + 1) % CAPACITY;
    return particle;
  }

  /** The spots of spilt liquid as they are now. */
  drops(): Drop[] {
    return this.prints.filter(({ landed }) => landed <= this.clock).map(({ x, z, radius, medium, landed }) => {
      const spread = 1 - (1 - Math.min(1, (this.clock - landed) / SPREADING)) ** 3;
      return { x, z, radius: 2 * radius * (SPLAT + (1 - SPLAT) * spread), medium };
    });
  }

  clear(): void {
    for (const particle of this.particles) particle.birth = Infinity;
    this.poolsChanged ||= this.prints.length > 0;
    this.prints = [];
    this.show();
  }

  /** Turns the crumbs back, or forwards again up to where they were when `seconds` is negative. */
  rewind(seconds: number): void {
    this.rewound = true;
    this.clock = THREE.MathUtils.clamp(this.clock - seconds * REWIND_SPEED, 0, this.latest);
    if (this.prints.length > 0) this.changed = this.poolsChanged = true;
  }

  /** Call once per picture. The clock stands still with everything else, because rewinding skips such times too. */
  update(dt: number, jellyMoves: boolean): void {
    if (!this.rewound) {
      if (this.clock < this.latest) {
        for (const particle of this.particles) if (particle.made > this.clock) particle.birth = Infinity;
        this.prints = this.prints.filter((print) => print.made <= this.clock);
      }
      if (jellyMoves || this.particles.some((p) => p.birth < Infinity && p.rest > this.clock) || this.spreads) this.clock += dt;
      this.latest = this.clock;
    }
    this.rewound = false;
    if (dt > 0 && this.spreads) this.changed = this.poolsChanged = true;
    this.show();
  }

  /** Whether spilt liquid is still on its way or spreading. */
  private get spreads(): boolean {
    return this.prints.some(({ landed }) => landed + SPREADING > this.clock);
  }

  private show(): void {
    let changed = false;
    let any = false;
    this.top = 0;
    this.bounds.makeEmpty();
    this.particles.forEach((particle, index) => {
      const gone = particle.spilt && this.clock >= particle.rest;
      const moment = particle.birth > this.clock || gone ? -1 : Math.min(this.clock, particle.rest);
      if (moment >= 0) {
        any = true;
        this.top = Math.max(this.top, highest(particle));
        if (moment !== particle.shown) this.write(particle, index, moment);
        // Drops stretch to less than twice their size.
        const { min, max } = this.bounds, { place, radius } = particle;
        min.min(corner.copy(place).subScalar(2 * radius));
        max.max(corner.copy(place).addScalar(2 * radius));
      }
      if (moment === particle.shown) return;
      particle.shown = moment;
      changed = true;
      if (moment < 0) (this.position.array as Float32Array).fill(0, 3 * index * this.stride, 3 * (index + 1) * this.stride);
    });
    this.mesh.visible = any;
    if (!changed) return;
    this.changed = true;
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
  }

  private write(particle: Particle, index: number, moment: number): void {
    const { landed, radius, liquid, spilt } = particle;
    const positions = this.position.array as Float32Array;
    const normals = this.normal.array as Float32Array;
    const { position, velocity, rotation } = whereabouts(particle, moment);
    particle.place.copy(position);
    const flat = liquid && moment >= landed ? Math.min(1, (moment - landed) * FLATTENING) : 0;
    const wide = radius * (1 + 0.55 * flat);
    const tall = radius * (1 - (spilt ? 0.9 : 0.35) * flat);
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const speed = velocity.length();
    const heading = velocity.clone().divideScalar(Math.max(speed, 1e-6));
    const stretch = Math.min(speed * 0.09, 0.8);
    for (let v = 0; v < this.stride; v++) {
      p.fromArray(this.shape, 3 * v);
      n.fromArray(this.shapeNormal, 3 * v);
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
      p.toArray(positions, 3 * (index * this.stride + v));
      n.toArray(normals, 3 * (index * this.stride + v));
    }
  }
}

const corner = new THREE.Vector3();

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
  const turn = new THREE.Quaternion().setFromAxisAngle(spin.clone().divideScalar(Math.max(speed, 1e-6)), speed * t);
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
