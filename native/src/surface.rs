//! What contact search needs to know about a body: limits, bounds, contact points and gradients.

use crate::contacts::FILM;
use crate::lane::{V, Vec3, max, min, sqrt};
use crate::world::{Body, Standing, World, hypot2};

const MAX_SPEED: f64 = 45.0;
/// Pieces beyond this distance from the centre of the table are pushed back.
const EDGE: f64 = 6.2;
const EDGE_PULL: f64 = 160.0;
/// The fastest parts of a body move about this much faster, relative to its mean, than the average part.
const SPREAD: f64 = 1.5;
/// A foot with less area than this lets air in sooner, so that its film is weaker. Sideways it hardly holds.
const WIDE_FOOT: f64 = 1.25;

/// Applies the limits on speed and place. Returns false if the body has lost its numbers and needs a rescue.
pub unsafe fn limit_motion(w: &World, body: &mut Body, span: f64) -> bool {
    unsafe {
        let mut top = 0.0;
        let first = body.first_node as usize;
        for i in first..first + body.node_count as usize {
            let (x, v) = (w.arrays.x.add(3 * i), w.arrays.v.add(3 * i));
            let [px, py, pz] = *(x as *const [f64; 3]);
            // `Math.hypot` rounds in its own way, so the plain square only rules out what is clearly inside.
            if !(px * px + pz * pz < 0.99 * EDGE * EDGE) {
                let radius = hypot2(px, pz);
                if radius > EDGE {
                    let (nx, nz) = (px / radius, pz / radius);
                    let outward = max(0.0, *v * nx + *v.add(2) * nz);
                    let push = EDGE_PULL * (radius - EDGE) * span + outward * min(1.0, 12.0 * span);
                    *v -= push * nx;
                    *v.add(2) -= push * nz;
                }
            }
            let speed = Vec3::load(v);
            let mut square = speed.dot(speed);
            if !(square + px + py + pz).is_finite() {
                return false;
            }
            if square > MAX_SPEED * MAX_SPEED {
                speed.scale(MAX_SPEED / sqrt(square)).store(v);
                square = MAX_SPEED * MAX_SPEED;
            }
            if square > top {
                top = square;
            }
        }
        body.top_speed = sqrt(top);
        measure_drift(w, body);
        true
    }
}

unsafe fn measure_drift(w: &World, body: &mut Body) {
    unsafe {
        let v = w.arrays.v.add(3 * body.first_node as usize);
        let count = body.node_count as f64;
        let mut drift = Vec3::new(0.0, 0.0, 0.0);
        for i in 0..body.node_count as usize {
            let s = Vec3::load(v.add(3 * i));
            drift = drift + Vec3 { xy: s.xy / V::splat(count), z: s.z / V::splat(count) };
        }
        let mut sum = 0.0;
        for i in 0..body.node_count as usize {
            let d = Vec3::load(v.add(3 * i)) - drift;
            let [x, y, z] = Vec3 { xy: d.xy * d.xy, z: d.z * d.z }.parts();
            sum = sum + x + y + z;
        }
        body.drift = drift.parts();
        body.spread = SPREAD * sqrt(sum / count);
    }
}

pub unsafe fn update_gradients(w: &World, body: &Body) {
    unsafe {
        for cell in body.first_cell..body.first_cell + body.cell_count {
            let g = *w.arrays.cell_scale.add(cell as usize);
            let corners = w.corners(cell);
            let [a, b, d, e, p, q, r, s] = corners.map(|n| Vec3::load(w.arrays.x.add(3 * n as usize)));
            let u = (b - a + e - d + q - p + s - r).scale(g).parts();
            let v = (d + e - a - b + r + s - p - q).scale(g).parts();
            let n = (p + q + r + s - a - b - d - e).scale(g).parts();
            let out = &mut *(w.arrays.gradient.add(9 * cell as usize) as *mut [[f64; 3]; 3]);
            for k in 0..3 {
                out[k] = [u[k], v[k], n[k]];
            }
        }
    }
}

/// World positions of the contact points and the bounds of the body. The normals follow the cofactor of
/// the gradient, which must be up to date for them.
pub unsafe fn update_contact_points(w: &World, body: &mut Body, normals: bool) {
    unsafe {
        let a = &w.arrays;
        let mut low = Vec3::new(f64::INFINITY, f64::INFINITY, f64::INFINITY);
        let mut high = -low;
        let first = body.first_contact as usize;
        for i in first..first + body.contact_count as usize {
            let cell = *a.contact_cell.add(i);
            let corners = w.corners(cell);
            let mut p = Vec3::new(0.0, 0.0, 0.0);
            for k in 0..8 {
                let b = V::load_splat(a.contact_weight.add(8 * i + k));
                let q = Vec3::load(a.x.add(3 * corners[k] as usize));
                p.xy += b * q.xy;
                p.z += b * q.z;
            }
            p.store(a.contact_point.add(3 * i));
            low = Vec3 { xy: p.xy.less(low.xy), z: p.z.less(low.z) };
            high = Vec3 { xy: p.xy.more(high.xy), z: p.z.more(high.z) };
            if normals {
                let normal = turn(&*(a.gradient.add(9 * cell as usize) as *const [f64; 9]), &*(a.contact_rest_normal.add(3 * i) as *const [f64; 3]));
                *(a.contact_normal.add(3 * i) as *mut [f64; 3]) = normal;
            }
        }
        body.low = low.parts();
        body.high = high.parts();
    }
}

#[inline(always)]
fn turn(gradient: &[f64; 9], n: &[f64; 3]) -> [f64; 3] {
    let [a, b, c, d, e, f, h, i, j] = *gradient;
    let x = (e * j - f * i) * n[0] + (f * h - d * j) * n[1] + (d * i - e * h) * n[2];
    let y = (c * i - b * j) * n[0] + (a * j - c * h) * n[1] + (b * h - a * i) * n[2];
    let z = (b * f - c * e) * n[0] + (c * d - a * f) * n[1] + (a * e - b * d) * n[2];
    let length = sqrt(x * x + y * y + z * z);
    let s = if length > 1e-12 { 1.0 / length } else { 0.0 };
    [x * s, y * s, z * s]
}

/// Appends the contact points of the body that may reach the table within `span` seconds to the list.
pub unsafe fn detect_table(w: &mut World, index: u32, span: f64) {
    unsafe {
        let body = &mut w.bodies()[index as usize];
        let margin = FILM + 1.5 * body.top_speed * span;
        if body.low[1] > margin {
            return;
        }
        let a = &w.arrays;
        let mut foot = 0.0;
        let mut count = w.counts.table;
        for contact in body.first_contact..body.first_contact + body.contact_count {
            let i = contact as usize;
            if *a.table_grip.add(i) > 0.0 {
                foot += *a.contact_area.add(i);
            }
            if *a.contact_point.add(3 * i + 1) > margin {
                continue;
            }
            *a.table.add(count as usize) = Standing { contact, body: index };
            count += 1;
        }
        body.seal = min(1.0, foot / WIDE_FOOT);
        w.counts.table = count;
    }
}
