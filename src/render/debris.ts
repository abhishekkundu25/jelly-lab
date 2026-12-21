import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec3 } from "../core/types";
import { jellyGeometry } from "./jellyGeometry";

const CAPACITY = 260;
/** Surface kind that only the shaders know. See DROP in jelly.frag.glsl. */
const DROP = 3;
const GRAVITY = 24;
const TABLE_RADIUS = 9;

interface Particle {
  active: boolean;
  settled: boolean;
  liquid: boolean;
  radius: number;
  flat: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotation: THREE.Quaternion;
  spin: THREE.Vector3;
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
  private moving = false;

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
      this.particles.push({
        active: false, settled: true, liquid: false, radius: 0, flat: 0,
        position: new THREE.Vector3(), velocity: new THREE.Vector3(),
        rotation: new THREE.Quaternion(), spin: new THREE.Vector3(),
      });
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
      const particle = this.particles[this.next]!;
      const liquid = Math.random() < 0.62;
      const size = Math.random() ** 2.5;
      particle.active = true;
      particle.settled = false;
      particle.liquid = liquid;
      particle.radius = liquid ? 0.012 + 0.03 * size : 0.02 + 0.065 * size;
      particle.flat = 0;
      const spray = new THREE.Vector3().randomDirection();
      particle.position.set(...point).addScaledVector(spray, 0.08 * Math.random());
      particle.position.y = Math.max(particle.position.y, particle.radius);
      particle.velocity.copy(push).multiplyScalar(1 + 3.5 * Math.random() * (0.4 + amount))
        .addScaledVector(spray, 1.2 + 1.6 * Math.random() * (0.5 + amount));
      particle.velocity.y = Math.abs(particle.velocity.y) * 0.8 + 1.5 * Math.random();
      particle.rotation.random();
      particle.spin.randomDirection().multiplyScalar(14 * Math.random());
      (this.code.array as Float32Array).fill(flavour * 4 + DROP, this.next * this.stride, (this.next + 1) * this.stride);
      this.next = (this.next + 1) % CAPACITY;
    }
    this.code.needsUpdate = true;
    this.mesh.visible = true;
    this.moving = true;
  }

  clear(): void {
    for (const particle of this.particles) particle.active = false;
    (this.position.array as Float32Array).fill(0);
    this.position.needsUpdate = true;
    this.mesh.visible = false;
    this.moving = false;
  }

  /** Returns whether anything moved. */
  update(dt: number): boolean {
    if (!this.moving) return false;
    this.moving = false;
    const turn = new THREE.Quaternion();
    this.particles.forEach((particle, index) => {
      if (!particle.active || particle.settled) return;
      this.moving = true;
      this.advance(particle, dt, turn);
      this.write(particle, index);
    });
    this.position.needsUpdate = true;
    this.normal.needsUpdate = true;
    return true;
  }

  private advance(particle: Particle, dt: number, turn: THREE.Quaternion): void {
    const { position, velocity, spin, radius } = particle;
    if (particle.flat > 0) {
      particle.flat = Math.min(1, particle.flat + dt * 9);
      if (particle.flat === 1) particle.settled = true;
      return;
    }
    velocity.y -= GRAVITY * dt;
    position.addScaledVector(velocity, dt);
    const speed = spin.length();
    if (speed > 0) particle.rotation.premultiply(turn.setFromAxisAngle(spin.clone().divideScalar(speed), speed * dt));
    const onTable = Math.hypot(position.x, position.z) < TABLE_RADIUS;
    if (!onTable && position.y < -4) {
      particle.settled = true;
      return;
    }
    if (!onTable || position.y > radius * 0.8) return;
    position.y = radius * 0.8;
    if (particle.liquid) {
      particle.flat = 0.01;
      velocity.set(0, 0, 0);
      return;
    }
    velocity.y = Math.abs(velocity.y) * 0.32;
    velocity.x *= 0.55;
    velocity.z *= 0.55;
    spin.multiplyScalar(0.5);
    if (velocity.lengthSq() < 0.12) particle.settled = true;
  }

  private write(particle: Particle, index: number): void {
    const positions = this.position.array as Float32Array;
    const normals = this.normal.array as Float32Array;
    const { position, rotation, radius, liquid, flat, velocity } = particle;
    const wide = radius * (1 + 0.55 * flat);
    const tall = radius * (1 - 0.35 * flat);
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();
    const speed = velocity.length();
    const heading = speed > 0.01 ? velocity.clone().divideScalar(speed) : new THREE.Vector3(0, 1, 0);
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
