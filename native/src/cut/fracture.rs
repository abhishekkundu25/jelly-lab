//! The cut surface: a height field over a plane, in world space.

use crate::number::{Vector, dot, floor, hypot2, minus, sin};

/// Written by `fractureOf` in src/geometry/cut.ts, with what needs functions that every engine rounds in its own way.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct Fracture {
    pub origin: Vector,
    pub normal: Vector,
    pub tangent_u: Vector,
    pub tangent_v: Vector,
    /// Height of the relief, or 0 for a plane.
    amplitude: f64,
    /// The height is never beyond this.
    pub reach: f64,
    /// Where the ribs spread from.
    focus: [f64; 2],
    /// The cosine and sine of 256 directions.
    directions: *const [f64; 2],
    seed: i32,
}

fn to_int(x: f64) -> i32 {
    x as i64 as i32
}

/// A repeatable integer from 0 to 255.
fn hash(i: i32, j: i32, seed: i32) -> usize {
    let h = i.wrapping_mul(374761393).wrapping_add(j.wrapping_mul(668265263)).wrapping_add(seed.wrapping_mul(1274126177)) as u32;
    let h = (h ^ (h >> 13)).wrapping_mul(1103515245);
    let h = (h ^ (h >> 16)).wrapping_mul(2246822519);
    ((h ^ (h >> 15)) & 255) as usize
}

impl Fracture {
    pub fn shifted(&self, shift: f64) -> Fracture {
        let mut moved = *self;
        for k in 0..3 {
            moved.origin[k] = self.origin[k] + shift * self.normal[k];
        }
        moved
    }

    /// Broad scoops, faint arcs that spread from a point outside like the ribs of a shell, and grain.
    pub fn height(&self, u: f64, v: f64) -> f64 {
        if self.amplitude == 0.0 {
            return 0.0;
        }
        let noise = |x: f64, y: f64, layer: i32| self.noise(x, y, self.seed.wrapping_add(layer));
        let warp_u = u + 0.12 * noise(u * 2.3, v * 2.3, 11);
        let warp_v = v + 0.12 * noise(u * 2.3, v * 2.3, 12);
        let scoops = noise(warp_u * 1.5, warp_v * 1.5, 13);
        let lumps = noise(warp_u * 3.7, warp_v * 3.7, 14);
        let distance = hypot2(warp_u - self.focus[0], warp_v - self.focus[1]);
        let presence = 0.5 + 0.5 * noise(u * 1.9, v * 1.9, 15);
        let ribs = sin(distance * 30.0 + 2.5 * lumps) * presence;
        let grain = noise(warp_u * 8.5, warp_v * 8.5, 16);
        self.amplitude * (0.9 * scoops + 0.3 * lumps + 0.1 * ribs + 0.12 * grain)
    }

    fn noise(&self, x: f64, y: f64, seed: i32) -> f64 {
        let (low_x, low_y) = (floor(x), floor(y));
        let (i, j) = (to_int(low_x), to_int(low_y));
        let (fx, fy) = (x - low_x, y - low_y);
        let slope = |i: i32, j: i32, x: f64, y: f64| {
            let [a, b] = unsafe { *self.directions.add(hash(i, j, seed)) };
            a * x + b * y
        };
        let next = |i: i32| i.wrapping_add(1);
        let sx = fx * fx * fx * (fx * (6.0 * fx - 15.0) + 10.0);
        let sy = fy * fy * fy * (fy * (6.0 * fy - 15.0) + 10.0);
        let low = slope(i, j, fx, fy) * (1.0 - sx) + slope(next(i), j, fx - 1.0, fy) * sx;
        let high = slope(i, next(j), fx, fy - 1.0) * (1.0 - sx) + slope(next(i), next(j), fx - 1.0, fy - 1.0) * sx;
        1.4 * (low * (1.0 - sy) + high * sy)
    }

    #[inline(always)]
    pub fn above_plane(&self, world: Vector) -> f64 {
        dot(minus(world, self.origin), self.normal)
    }

    #[inline(always)]
    pub fn signed_distance(&self, world: Vector) -> f64 {
        let plain = self.above_plane(world);
        if self.reach == 0.0 || plain.abs() > self.reach + 0.1 {
            return plain;
        }
        let from = minus(world, self.origin);
        plain - self.height(dot(from, self.tangent_u), dot(from, self.tangent_v))
    }

    /// The normal at a point of the fracture, not of unit length, towards the positive side.
    pub fn normal_at(&self, world: Vector) -> Vector {
        const STEP: f64 = 2e-3;
        let (mut slope_u, mut slope_v) = (0.0, 0.0);
        if self.reach > 0.0 {
            let from = minus(world, self.origin);
            let (u, v) = (dot(from, self.tangent_u), dot(from, self.tangent_v));
            let here = self.height(u, v);
            slope_u = (self.height(u + STEP, v) - here) / STEP;
            slope_v = (self.height(u, v + STEP) - here) / STEP;
        }
        core::array::from_fn(|k| self.normal[k] - slope_u * self.tangent_u[k] - slope_v * self.tangent_v[k])
    }
}
