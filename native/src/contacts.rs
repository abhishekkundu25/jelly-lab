//! The contact solver. A port of `solvePairs`, `solveTools` and `solveTable` in
//! bench/reference/physics/contacts.ts, operation by operation. Read that file for the reasons.

use crate::lane::{V, Vec3, max, min, sqrt};
use crate::world::{Body, World, impact};

const TABLE_STATIC: f64 = 0.7;
const TABLE_KINETIC: f64 = 0.35;
/// Share of the friction that is left while the foot is slick.
const SLICK: f64 = 0.05;
const JELLY_STATIC: f64 = 0.4;
const JELLY_KINETIC: f64 = 0.25;
const TOOL_STATIC: f64 = 0.35;
const TOOL_KINETIC: f64 = 0.25;

/// Fastest speed at which an existing overlap is undone, so that deep overlaps do not launch anything.
const TABLE_RECOVERY: f64 = 6.0;
const JELLY_RECOVERY: f64 = 1.5;
const TOOL_RECOVERY: f64 = 12.0;

/// Share of an overlap between two bodies that is undone per substep. Less than all of it keeps piles calm.
const JELLY_GIVE: f64 = 0.2;
/// Share of the motion into each other that every contact of a large body stops per substep, on top of its
/// budget. Without it the weight above a contact pushes through. Rubble comes to rest sooner without.
const PRESS: f64 = 0.3;
/// An open contact is left alone for as long as twice the speed of its bodies plus this cannot close it.
const SAFE_SPEED: f64 = 2.0;
const MAX_WAIT: f64 = 12.0;

/// Height up to which a point still sticks to the table.
const TOUCHING: f64 = 1e-3;
const LOAD_BLEND: f64 = 0.15;

/// The wet film under resting jelly holds it like a suction cup. Its base rises only as fast as air
/// can creep in, so a slow pull peels it off from the edge while a fast one finds it stuck.
/// Force per area and speed.
const SUCTION: f64 = 4000.0;
/// Largest pull that the film bears, and the largest push sideways, in force per area.
const SUCTION_LIMIT: f64 = 1500.0;
const TACK: f64 = 700.0;
/// The film breaks at this height. Lifted a little, it fails within PEEL_TIME, and sliding wears it off within SLIP.
pub const FILM: f64 = 0.05;
const PEEL_TIME: f64 = 0.4;
const SLIP: f64 = 0.25;
/// Seconds of rest until a film has formed.
const FILM_TIME: f64 = 0.8;

const IMPACT_SPEED: f64 = 1.2;
const IMPACT_INTERVAL: f64 = 0.15;
const TOUCH_MEMORY: f64 = 0.1;

const TABLE: usize = 0;
const JELLY: usize = 1;
const TOOL: usize = 2;

/// Share of the tangential motion to undo, given the depth of the normal correction.
#[inline(always)]
fn friction(slide: f64, depth: f64, rest: f64, moving: f64) -> f64 {
    if slide <= rest * depth { 1.0 } else { (moving * depth) / slide }
}

#[inline(always)]
fn relative_speed(a: &Body, b: &Body) -> f64 {
    let d = [a.drift[0] - b.drift[0], a.drift[1] - b.drift[1], a.drift[2] - b.drift[2]];
    sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) + a.spread + b.spread
}

unsafe fn record(bodies: &mut [Body], body: u32, against: usize, speed: f64, x: f64, y: f64, z: f64) {
    unsafe {
        let b = &mut bodies[body as usize];
        if b.since_touch[against] > TOUCH_MEMORY && speed > IMPACT_SPEED && b.since_impact > IMPACT_INTERVAL {
            b.since_impact = 0.0;
            impact(body, against as u32, speed, x, y, z);
        }
        b.since_touch[against] = 0.0;
    }
}

/// The value of a node quantity at a point of a cell.
#[inline(always)]
unsafe fn blend(of: *const f64, corners: &[u32; 8], weights: *const f64) -> Vec3 {
    unsafe {
        let mut p = Vec3::new(0.0, 0.0, 0.0);
        for k in 0..8 {
            p = p + Vec3::load(of.add(3 * corners[k] as usize)).scale(*weights.add(k));
        }
        p
    }
}

/// Moves the corners of a cell so that the point moves by `f` times its inverse mass.
#[inline(always)]
unsafe fn apply(w: &World, corners: &[u32; 8], weights: *const f64, f: Vec3) {
    unsafe {
        for k in 0..8 {
            let n = corners[k] as usize;
            let x = w.arrays.x.add(3 * n);
            (Vec3::load(x) + f.scale(*weights.add(k) * *w.arrays.inv_mass.add(n))).store(x);
        }
    }
}

pub unsafe fn solve_table(w: &World, sticky: bool, dt: f64) {
    unsafe {
        let a = &w.arrays;
        let bodies = w.bodies();
        for i in 0..w.counts.table as usize {
            let at = *a.table.add(i);
            let id = at.contact as usize;
            let body = &bodies[at.body as usize];
            let corners = w.corners(*a.contact_cell.add(id));
            let weights = a.contact_weight.add(8 * id);
            // The point now and before, blended from the corners.
            let (mut p, mut q, mut z) = (V::splat(0.0), V::splat(0.0), V::splat(0.0));
            for k in 0..8 {
                let o = 3 * corners[k] as usize;
                let b = V::load_splat(weights.add(k));
                p += b * V::load(a.x.add(o));
                q += b * V::load(a.prev.add(o));
                z += b * V::gather(a.x.add(o + 2), a.prev.add(o + 2));
            }
            let (px, y, pz) = (p.first(), p.second(), z.first());
            let (qx, qy, qz) = (q.first(), q.second(), z.second());
            let grip = &mut *a.table_grip.add(id);
            let load = &mut *a.table_load.add(id);
            let anchor = &mut *(a.table_anchor.add(2 * id) as *mut [f64; 2]);
            if y > (if *grip > 0.0 { FILM } else { TOUCHING }) {
                *grip = 0.0;
                *load = 0.0;
                anchor[0] = f64::NAN;
                continue;
            }
            let inverse = *a.contact_inverse.add(id);
            let area = *a.contact_area.add(id);
            let mut depth = max(0.0, min(-y, max(0.0, qy - y) + TABLE_RECOVERY * dt));
            if !sticky {
                *grip = 0.0;
            } else if y <= TOUCHING {
                if body.welded == 0.0 {
                    *grip = min(1.0, *grip + dt / FILM_TIME);
                }
            } else {
                *grip = max(0.0, *grip - dt / PEEL_TIME);
            }
            let rise = y - max(0.0, qy);
            if rise > 0.0 {
                let open = 1.0 - max(0.0, y) / FILM;
                let hold = SUCTION * body.seal * *grip * (open * open) * area * inverse * dt;
                depth = -min((rise * hold) / (1.0 + hold), SUCTION_LIMIT * body.seal * area * inverse * dt * dt);
            }
            *load += (depth.abs() - *load) * LOAD_BLEND;
            if anchor[0].is_nan() {
                *anchor = [qx, qz];
            }
            let (sx, sz) = (px - anchor[0], pz - anchor[1]);
            let slide = sqrt(sx * sx + sz * sz);
            let wet = if body.slick > 0.0 { SLICK } else { 1.0 };
            let tack = TACK * body.seal4 * *grip * area * inverse * dt * dt;
            let hold = if slide <= tack { 1.0 } else { friction(slide, *load + tack / TABLE_KINETIC, wet * TABLE_STATIC, wet * TABLE_KINETIC) };
            if hold < 1.0 {
                *grip = max(0.0, *grip - (slide * (1.0 - hold)) / SLIP);
                *anchor = [px - sx * hold, pz - sz * hold];
            }
            let f = Vec3::new((-sx * hold) / inverse, depth / inverse, (-sz * hold) / inverse);
            let push = a.contact_push.add(8 * id);
            for k in 0..8 {
                let x = a.x.add(3 * corners[k] as usize);
                (Vec3::load(x) + f.scale(*push.add(k))).store(x);
            }
            if body.since_touch[TABLE] > 0.0 {
                let point = a.contact_point.add(3 * id);
                record(bodies, at.body, TABLE, (qy - y) / dt, *point, 0.0, *point.add(2));
            }
        }
    }
}

/// `ahead` is the time from the end of the substep until the tools reach the pose the app gave them.
pub unsafe fn solve_tools(w: &World, dt: f64, ahead: f64) {
    unsafe {
        let a = &w.arrays;
        for i in 0..w.counts.touches as usize {
            let touch = &*a.touches.add(i);
            let tool = &*a.tools.add(touch.tool as usize);
            let id = touch.contact as usize;
            let corners = w.corners(*a.contact_cell.add(id));
            let weights = a.contact_weight.add(8 * id);
            let p = blend(a.x, corners, weights);
            let (center, velocity) = (Vec3::load(tool.center.as_ptr()), Vec3::load(tool.velocity.as_ptr()));
            let from = p - center + velocity.scale(ahead);
            let n: Vec3;
            let mut depth: f64;
            if tool.slab == 0 {
                let distance = from.length();
                if distance >= tool.radius || distance < 1e-6 {
                    continue;
                }
                n = Vec3 { xy: from.xy / V::splat(distance), z: from.z / V::splat(distance) };
                depth = tool.radius - distance;
            } else {
                let axis = (touch.face >> 1) as usize;
                let sign = if touch.face & 1 == 1 { 1.0 } else { -1.0 };
                let along = |k: usize| from.dot(Vec3::load(tool.axis[k].as_ptr()));
                if (0..3).any(|k| k != axis && along(k).abs() > tool.half[k]) {
                    continue;
                }
                depth = tool.half[axis] - sign * along(axis);
                if depth <= 0.0 {
                    continue;
                }
                n = Vec3::load(tool.axis[axis].as_ptr()).scale(sign);
            }
            let motion = p - blend(a.prev, corners, weights) - velocity.scale(dt);
            let normal = motion.dot(n);
            depth = min(depth, max(0.0, -normal) + TOOL_RECOVERY * dt);
            let motion = motion - n.scale(normal);
            let slip = friction(motion.length(), depth, TOOL_STATIC, TOOL_KINETIC);
            let f = n.scale(depth) - motion.scale(slip);
            let inverse = V::splat(*a.contact_inverse.add(id));
            apply(w, corners, weights, Vec3 { xy: f.xy / inverse, z: f.z / inverse });
            let [x, y, z] = p.parts();
            record(w.bodies(), touch.body, if tool.standing != 0 { TABLE } else { TOOL }, -normal / dt, x, y, z);
        }
    }
}

pub unsafe fn solve_joints(w: &World, dt: f64) {
    unsafe {
        let a = &w.arrays;
        for i in 0..w.counts.joints as usize {
            let joint = &mut *a.joints.add(i);
            if joint.wait > 0 {
                joint.wait -= 1;
                continue;
            }
            let bodies = w.bodies();
            let corners = [w.corners(joint.cell[0]), w.corners(joint.cell[1])];
            let weights = [joint.weights[0].as_ptr(), joint.weights[1].as_ptr()];
            let p = blend(a.x, corners[0], weights[0]);
            let q = blend(a.x, corners[1], weights[1]);
            let n = Vec3::load(joint.normal.as_ptr());
            let gap = (p - q).dot(n);
            let load = &mut *a.last_load.add(joint.slot as usize);
            let (one, two) = (&bodies[joint.body[0] as usize], &bodies[joint.body[1] as usize]);
            if gap > TOUCHING {
                *load = 0.0;
                joint.wait = min(MAX_WAIT, gap / (dt * (SAFE_SPEED + 2.0 * relative_speed(one, two)))) as u32;
                continue;
            }
            let wa = if one.asleep != 0 { 0.0 } else { joint.inverse[0] };
            let wb = if two.asleep != 0 { 0.0 } else { joint.inverse[1] };
            if wa + wb == 0.0 {
                continue;
            }
            let [nx, ny, nz] = joint.normal;
            let [bx, by, bz] = blend(a.prev, corners[0], weights[0]).parts();
            let mut normal = gap - bx * nx - by * ny - bz * nz;
            normal += blend(a.prev, corners[1], weights[1]).dot(n);
            let overlap = max(0.0, -gap);
            let press = if one.large != 0 || two.large != 0 { -PRESS * normal } else { 0.0 };
            let depth = min(overlap, max(joint.speed * dt, press) + min(JELLY_RECOVERY * dt, JELLY_GIVE * overlap));
            joint.speed = max(0.0, joint.speed - depth / dt);
            *load += (depth - *load) * LOAD_BLEND;
            let anchor = Vec3::load(joint.anchor.as_ptr());
            let s = p - q - anchor;
            let s = s - n.scale(s.dot(n));
            let hold = friction(s.length(), *load, JELLY_STATIC, JELLY_KINETIC);
            if hold < 1.0 {
                (anchor + s.scale(1.0 - hold)).store(joint.anchor.as_mut_ptr());
            }
            let f = (n.scale(depth) - s.scale(hold)).scale(1.0 / (wa + wb));
            if wa > 0.0 {
                apply(w, corners[0], weights[0], f);
            }
            if wb > 0.0 {
                apply(w, corners[1], weights[1], -f);
            }
            let (mover, other) = if one.top_speed > two.top_speed { (joint.body[0], joint.body[1]) } else { (joint.body[1], joint.body[0]) };
            let [x, y, z] = p.parts();
            record(bodies, mover, JELLY, -normal / dt, x, y, z);
            bodies[other as usize].since_touch[JELLY] = 0.0;
        }
    }
}
