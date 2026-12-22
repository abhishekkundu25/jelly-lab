//! Triangles from the field, by surface nets: one vertex in each cell that the surface goes through, and two triangles
//! for each edge between a node inside and one outside. The liquid ends at its own surface or at a wall. Where both
//! meet the cell has two vertices in one place, one with the normal of each.

use crate::field::{FAR, Field};
use crate::grid::{Block, EDGE, NODES};
use crate::lane::{F, sqrt};
use crate::{Lists, Skin};
use core::arch::wasm32::{i16x8_narrow_i32x4, i32x4_shuffle, i32x4_trunc_sat_f32x4, v128_store64_lane};

/// A block with one more node before it and two behind it, in rows of 12.
const ROW: usize = 12;
const PLANE: usize = ROW * 11;
type Around = [f32; PLANE * 11 + 4];

static NOTHING: [f32; NODES] = [-0.5; NODES];
static NO_WALL: [f32; NODES] = [FAR; NODES];
static mut VALUES: Around = [0.0; PLANE * 11 + 4];
static mut AWAY: Around = [0.0; PLANE * 11 + 4];

/// Writes vertices.
struct Pen<'a> {
    lists: &'a mut Lists,
    /// Which way each vertex faces, as four floats.
    ways: *mut F,
    cell: f32,
    most: usize,
    low: F,
    high: F,
}

impl Pen<'_> {
    /// `at` is in cells and `out` any length.
    #[inline(always)]
    unsafe fn put(&mut self, at: F, out: F) {
        unsafe {
            let v = self.lists.vertices;
            if v >= self.most {
                return;
            }
            self.lists.vertices = v + 1;
            let place = at * F::all(self.cell);
            self.low = self.low.min(place);
            self.high = self.high.max(place);
            place.store(self.lists.position.add(v) as *mut f32);
            *self.ways.add(v) = unit(out);
        }
    }
}

#[inline(always)]
fn unit(a: F) -> F {
    a * F::all(1.0 / sqrt((a * a).sum().max(1e-20)))
}

/// Lets each vertex face like those around it. Single particles make waves in the surface that are far too low to see,
/// but not in what it mirrors. This blends along the surface only, so both sides of a sheet keep their own direction.
unsafe fn even(lists: &Lists, [from, to]: [*mut F; 2]) {
    unsafe {
        for v in 0..lists.vertices {
            *to.add(v) = F::all(0.0);
        }
        for quad in 0..lists.indices / 6 {
            let [a, b, c, _, _, d] = *(lists.index.add(6 * quad) as *const [u32; 6]);
            let all = [a, b, c, d].map(|v| v as usize);
            let sum = *from.add(all[0]) + *from.add(all[1]) + *from.add(all[2]) + *from.add(all[3]);
            for v in all {
                *to.add(v) += sum;
            }
        }
        for v in 0..lists.vertices {
            let whole = i32x4_trunc_sat_f32x4((unit(*to.add(v)) * F::all(32767.0)).0);
            v128_store64_lane::<0>(i16x8_narrow_i32x4(whole, whole), lists.normal.add(v) as *mut u64);
        }
    }
}

pub unsafe fn net(skin: &mut Skin) {
    unsafe {
        let Skin { lists, field, cell, most_vertices, ways, .. } = skin;
        let mut pen = Pen { low: F::all(f32::INFINITY), high: F::all(f32::NEG_INFINITY), lists, ways: ways[0], cell: *cell, most: *most_vertices };
        for b in 0..field.grid.count {
            vertices(field, b, &mut pen);
        }
        let Pen { low, high, .. } = pen;
        lists.low = [low.at::<0>(), low.at::<1>(), low.at::<2>()];
        lists.high = [high.at::<0>(), high.at::<1>(), high.at::<2>()];
        if lists.vertices < *most_vertices {
            for b in 0..field.grid.count {
                faces(field, b, lists);
            }
            even(lists, *ways);
        }
    }
}

/// The block itself and those after it along each axis, by bits.
#[inline(always)]
unsafe fn after(field: &Field, block: usize) -> [Option<usize>; 8] {
    unsafe {
        let [x, y, z] = (*field.grid.blocks.add(block)).at;
        core::array::from_fn(|k| if k == 0 { Some(block) } else { field.grid.find([x + (k & 1) as i32, y + (k >> 1 & 1) as i32, z + (k >> 2) as i32]) })
    }
}

/// Finds the cells of a block that the surface goes through, and makes their vertices.
unsafe fn vertices(field: &mut Field, block: usize, pen: &mut Pen) {
    unsafe {
        let next = after(field, block);
        let mut rows = [[0u32; 9]; 9];
        for (k, one) in next.iter().enumerate() {
            let Some(one) = one else { continue };
            let inside = &(*field.grid.blocks.add(*one)).inside;
            let (ys, zs) = (if k & 2 == 0 { 0..8 } else { 8..9 }, if k & 4 == 0 { 0..8 } else { 8..9 });
            for z in zs {
                for y in ys.clone() {
                    let bits = inside[(y & 7) + 8 * (z & 7)] as u32;
                    rows[z][y] |= if k & 1 == 0 { bits } else { (bits & 1) << 8 };
                }
            }
        }
        let Block { at, active, twin, first, .. } = &mut *field.grid.blocks.add(block);
        let mut any = 0;
        for z in 0..8 {
            for y in 0..8 {
                let (a, b, c, d) = (rows[z][y], rows[z][y + 1], rows[z + 1][y], rows[z + 1][y + 1]);
                let (some, all) = (a | b | c | d, a & b & c & d);
                let here = (some | some >> 1) & !(all & all >> 1) & 0xff;
                active[y + 8 * z] = here as u8;
                any |= here;
            }
        }
        *twin = [0; 64];
        if any == 0 {
            return;
        }
        let walled = next.iter().any(|b| b.is_some_and(|b| (*field.grid.blocks.add(b)).wall > 0));
        let corner = F::new((at[0] * 8) as f32, (at[1] * 8) as f32, (at[2] * 8) as f32, 0.0);
        let (at, active) = (*at, *active);
        let values = &mut *(&raw mut VALUES);
        gather(field, at, values, |b| b.map_or(NOTHING.as_ptr(), |b| field.grid.values.add(b) as *const f32));
        let away = &mut *(&raw mut AWAY);
        if walled {
            gather(field, at, away, |b| match b.map(|b| (*field.grid.blocks.add(b)).wall) {
                None | Some(0) => NO_WALL.as_ptr(),
                Some(wall) => (*field.walls.add(wall as usize - 1)).away.as_ptr(),
            });
        }
        for row in 0..64 {
            first[row] = pen.lists.vertices as u32;
            let mut left = active[row] as u32;
            while left != 0 {
                let x = left.trailing_zeros() as usize;
                left &= left - 1;
                let (y, z) = (row & 7, row >> 3);
                let from = 1 + x + ROW * (1 + y) + PLANE * (1 + z);
                let corner = corner + F::new(x as f32, y as f32, z as f32, 0.0);
                if walled && at_wall(away, from) {
                    if walled_cell(values, away, from, corner, pen) {
                        twin[row] |= 1 << x;
                    }
                } else {
                    let p = crossing(values, from);
                    let (value, slope) = sample(values, from, p);
                    pen.put(corner + step(p, value, slope), F::all(0.0) - slope);
                }
            }
        }
    }
}

unsafe fn gather(field: &Field, [x, y, z]: [i32; 3], out: &mut Around, list: impl Fn(Option<usize>) -> *const f32) {
    unsafe {
        let lists: [*const f32; 27] = core::array::from_fn(|k| list(field.grid.find([x + k as i32 % 3 - 1, y + k as i32 / 3 % 3 - 1, z + k as i32 / 9 - 1])));
        for iz in 0..11 {
            let (bz, z) = ((iz + 7) / 8, (iz + 7) % 8);
            for iy in 0..11 {
                let (by, y) = ((iy + 7) / 8, (iy + 7) % 8);
                let k = 3 * by + 9 * bz;
                let from = 8 * y + 64 * z;
                let to = out.as_mut_ptr().add(ROW * iy + PLANE * iz);
                *to = *lists[k].add(from + 7);
                F::load(lists[k + 1].add(from)).store(to.add(1));
                F::load(lists[k + 1].add(from + 4)).store(to.add(5));
                *(to.add(9) as *mut u64) = (lists[k + 2].add(from) as *const u64).read_unaligned();
            }
        }
    }
}

/// The values at the corners of a cell: those with the lower z, then the others.
#[inline(always)]
unsafe fn corners(values: &Around, from: usize) -> (F, F) {
    unsafe {
        let v = values.as_ptr().add(from);
        (F::pairs(v, v.add(ROW)), F::pairs(v.add(PLANE), v.add(PLANE + ROW)))
    }
}

#[inline(always)]
unsafe fn at_wall(away: &Around, from: usize) -> bool {
    unsafe {
        let (a, b) = corners(away, from);
        a.min(b).above(F::all(0.0)).bits() != 15
    }
}

/// The values at the lower and at the upper ends of the edges of a cell, for the four edges along each axis.
#[inline(always)]
unsafe fn ends(values: &Around, from: usize) -> [[F; 2]; 3] {
    unsafe {
        let (c, d) = corners(values, from);
        [
            [F(i32x4_shuffle::<0, 2, 4, 6>(c.0, d.0)), F(i32x4_shuffle::<1, 3, 5, 7>(c.0, d.0))],
            [F(i32x4_shuffle::<0, 1, 4, 5>(c.0, d.0)), F(i32x4_shuffle::<2, 3, 6, 7>(c.0, d.0))],
            [c, d],
        ]
    }
}

/// Where along each edge its ends have value 0 in between, or `none`.
#[inline(always)]
fn zero([a, b]: [F; 2], none: F) -> F {
    let across = a.above(F::all(0.0)).differs(b.above(F::all(0.0)));
    across.pick(a / across.pick(a - b, F::all(1.0)), none)
}

/// The mean of some places on the edges of a cell, given where along its edge each is and a mask of those that count.
#[inline(always)]
fn mean([(tx, mx), (ty, my), (tz, mz)]: [(F, F); 3]) -> [f32; 3] {
    let one = F::all(1.0);
    let (tx, ty, tz) = (tx & mx, ty & my, tz & mz);
    let (mx, my, mz) = (mx & one, my & one, mz & one);
    let (low, high) = (F::new(0.0, 1.0, 0.0, 1.0), F::new(0.0, 0.0, 1.0, 1.0));
    let part = 1.0 / (mx + my + mz).sum();
    [(tx + low * (my + mz)).sum() * part, (ty + low * mx + high * mz).sum() * part, (tz + high * (mx + my)).sum() * part]
}

/// The mean of the places where the edges of a cell cross the surface.
#[inline(always)]
unsafe fn crossing(values: &Around, from: usize) -> [f32; 3] {
    let (none, long) = (F::all(-1.0), F::all(-0.5));
    mean(unsafe { ends(values, from) }.map(|ends| {
        let t = zero(ends, none);
        (t, t.above(long))
    }))
}

/// The value at a place in a cell and how it changes along each axis, blended from the corners.
#[inline(always)]
unsafe fn sample(values: &Around, from: usize, [x, y, z]: [f32; 3]) -> (f32, F) {
    unsafe {
        let v = values.as_ptr().add(from);
        let (a, b) = (v, v.add(PLANE));
        let level = F::new(1.0 - x, x, 1.0 - x, x) * F::new(1.0 - y, 1.0 - y, y, y);
        let (near, far) = (level * F::all(1.0 - z), level * F::all(z));
        let mid = F::pairs(a, a.add(ROW)) * near + F::pairs(b, b.add(ROW)) * far;
        let gx = (F::pairs(a.add(1), a.add(ROW + 1)) - F::pairs(a.sub(1), a.add(ROW - 1))) * near
            + (F::pairs(b.add(1), b.add(ROW + 1)) - F::pairs(b.sub(1), b.add(ROW - 1))) * far;
        let gy = (F::pairs(a.add(ROW), a.add(2 * ROW)) - F::pairs(a.sub(ROW), a)) * near
            + (F::pairs(b.add(ROW), b.add(2 * ROW)) - F::pairs(b.sub(ROW), b)) * far;
        let gz = (F::pairs(b, b.add(ROW)) - F::pairs(a.sub(PLANE), a.sub(PLANE).add(ROW))) * near
            + (F::pairs(b.add(PLANE), b.add(PLANE + ROW)) - F::pairs(a, a.add(ROW))) * far;
        (mid.sum(), F::new(gx.sum(), gy.sum(), gz.sum(), 0.0) * F::all(0.5))
    }
}

/// From a place in a cell towards where the value is 0, but not far out of the cell.
#[inline(always)]
fn step([x, y, z]: [f32; 3], value: f32, slope: F) -> F {
    let at = F::new(x, y, z, 0.0) - slope * F::all(value / (slope * slope).sum().max(1e-9));
    at.max(F::all(-0.1)).min(F::all(1.1))
}

/// Makes the vertices of a cell that a wall goes through. Returns whether it was two.
unsafe fn walled_cell(values: &Around, away: &Around, from: usize, corner: F, pen: &mut Pen) -> bool {
    unsafe {
        let (a, b) = corners(values, from);
        if a.min(b).above(F::all(0.0)).bits() == 15 {
            // Only the wall ends the liquid here.
            let p = crossing(away, from);
            let (value, slope) = sample(away, from, p);
            pen.put(corner + step(p, value, slope), F::all(0.0) - slope);
            return false;
        }
        let (one, two, none) = (F::all(1.0), F::all(2.0), F::all(0.0));
        let (free_ends, wall_ends) = (ends(values, from), ends(away, from));
        let (mut free, mut wall) = (0, 0);
        let mut p = mean([0, 1, 2].map(|k| {
            let [[a, b], [c, d]] = [free_ends[k], wall_ends[k]];
            let (in_a, in_b) = (a.min(c).above(none), b.min(d).above(none));
            let across = in_a.differs(in_b);
            // How far the liquid goes from the end that is inside, up to its own surface or up to the wall.
            let until = |ends: [F; 2]| {
                let t = zero(ends, two);
                in_a.pick(t, t.above(one).pick(two, one - t))
            };
            let (to_free, to_wall) = (until([a, b]), until([c, d]));
            let at_wall = to_free.above(to_wall) & across;
            wall |= at_wall.bits();
            free |= at_wall.differs(across).bits();
            let t = to_free.min(to_wall);
            (in_a.pick(t, one - t), across)
        }));
        if wall == 0 {
            let (value, slope) = sample(values, from, p);
            pen.put(corner + step(p, value, slope), none - slope);
            return false;
        }
        if free == 0 {
            let (value, slope) = sample(away, from, p);
            pen.put(corner + step(p, value, slope), none - slope);
            return false;
        }
        let mut out = (none, none);
        for _ in 0..2 {
            let ((f, a), (g, b)) = (sample(values, from, p), sample(away, from, p));
            out = (none - a, none - b);
            // The shortest way to where both are 0.
            let (aa, bb, ab) = ((a * a).sum() + 1e-9, (b * b).sum() + 1e-9, (a * b).sum());
            let det = (aa * bb - ab * ab).max(0.05 * aa * bb);
            let way = a * F::all((f * bb - g * ab) / det) + b * F::all((g * aa - f * ab) / det);
            let to = (F::new(p[0], p[1], p[2], 0.0) - way).max(F::all(-0.1)).min(F::all(1.1));
            p = [to.at::<0>(), to.at::<1>(), to.at::<2>()];
        }
        let at = corner + F::new(p[0], p[1], p[2], 0.0);
        pen.put(at, out.0);
        pen.put(at, out.1);
        true
    }
}

/// Whether a wall ends the liquid between two nodes of which one is inside. Of each its value and how far it is from walls.
#[inline(always)]
fn ends_at_wall(a: [f32; 2], b: [f32; 2]) -> bool {
    let (from, to) = if a[0] > 0.0 && a[1] > 0.0 { (a, b) } else { (b, a) };
    let until = |k: usize| if to[k] > 0.0 { 2.0 } else { from[k] / (from[k] - to[k]) };
    until(1) < until(0)
}

/// Where to look up the vertices of the cells in one row of a block.
#[derive(Clone, Copy)]
struct Row {
    active: u32,
    twin: u32,
    first: u32,
}

impl Row {
    const NONE: Row = Row { active: 0, twin: 0, first: 0 };

    #[inline(always)]
    unsafe fn of(field: &Field, block: Option<usize>, row: usize) -> Row {
        let Some(block) = block else { return Row::NONE };
        let b = unsafe { &*field.grid.blocks.add(block) };
        Row { active: b.active[row] as u32, twin: b.twin[row] as u32, first: b.first[row] }
    }

    #[inline(always)]
    fn vertex(self, x: usize, wall: bool) -> u32 {
        let below = (1 << x) - 1;
        self.first + (self.active & below).count_ones() + (self.twin & below).count_ones() + (wall && self.twin >> x & 1 == 1) as u32
    }
}

unsafe fn faces(field: &Field, block: usize, lists: &mut Lists) {
    unsafe {
        let b = &*field.grid.blocks.add(block);
        let [bx, by, bz] = b.at;
        let near = |k: usize| if k == 0 { Some(block) } else { field.grid.find([bx - (k & 1) as i32, by - (k >> 1 & 1) as i32, bz - (k >> 2) as i32]) };
        let next = |x: i32, y: i32, z: i32| field.grid.find([bx + x, by + y, bz + z]);
        // The nodes of a block are the lower ends of the edges whose faces it makes. Those edges can be in cells of the
        // blocks before it.
        let before: [Option<usize>; 8] = core::array::from_fn(near);
        let behind = [next(1, 0, 0), next(0, 1, 0), next(0, 0, 1)];
        let bits = |block: Option<usize>, row: usize| block.map_or(0, |b| (*field.grid.blocks.add(b)).inside[row] as u32);
        let node = |block: Option<usize>, k: usize| match block {
            None => [-0.5, FAR],
            Some(b) => {
                let wall = (*field.grid.blocks.add(b)).wall as usize;
                [(*field.grid.values.add(b))[k], if wall == 0 { FAR } else { (*field.walls.add(wall - 1)).away[k] }]
            }
        };
        let mut to = lists.index.add(lists.indices);
        for z in 0..EDGE {
            for y in 0..EDGE {
                let row = y + EDGE * z;
                let here = b.inside[row] as u32;
                let along_x = (here ^ (here >> 1 | (bits(behind[0], row) & 1) << 7)) & 0xff;
                let along_y = here ^ if y < 7 { b.inside[row + 1] as u32 } else { bits(behind[1], EDGE * z) };
                let along_z = here ^ if z < 7 { b.inside[row + EDGE] as u32 } else { bits(behind[2], y) };
                if along_x | along_y | along_z == 0 {
                    continue;
                }
                // The rows of cells at this one and before it along y and z, each with the one before it along x.
                let rows: [[Row; 2]; 4] = core::array::from_fn(|k| {
                    let (dy, dz) = (k & 1, k >> 1);
                    let block = (y < dy) as usize * 2 + (z < dz) as usize * 4;
                    let row = ((y + 8 - dy) & 7) + EDGE * ((z + 8 - dz) & 7);
                    [Row::of(field, before[block], row), Row::of(field, before[block + 1], row)]
                });
                let twins = rows.iter().flatten().any(|row| row.twin != 0);
                let vertex = |k: usize, x: usize, left: usize, wall: bool| if x >= left { rows[k][0].vertex(x - left, wall) } else { rows[k][1].vertex(7, wall) };
                for (axis, along) in [along_x, along_y, along_z].into_iter().enumerate() {
                    let mut left = along;
                    while left != 0 {
                        let x = left.trailing_zeros() as usize;
                        left &= left - 1;
                        let inside = here >> x & 1 == 1;
                        // It only matters where cells have two vertices.
                        let wall = twins && {
                            let k = x + EDGE * row;
                            let step = [1, EDGE, EDGE * EDGE][axis];
                            let other = if [x, y, z][axis] < 7 { node(Some(block), k + step) } else { node(behind[axis], k - 7 * step) };
                            ends_at_wall(node(Some(block), k), other)
                        };
                        // Around the edge, seen from its upper end.
                        let [p, q, r, s] = match axis {
                            0 => [vertex(0, x, 0, wall), vertex(1, x, 0, wall), vertex(3, x, 0, wall), vertex(2, x, 0, wall)],
                            1 => [vertex(0, x, 0, wall), vertex(2, x, 0, wall), vertex(2, x, 1, wall), vertex(0, x, 1, wall)],
                            _ => [vertex(0, x, 0, wall), vertex(0, x, 1, wall), vertex(1, x, 1, wall), vertex(1, x, 0, wall)],
                        };
                        let (q, s) = if inside { (q, s) } else { (s, q) };
                        *(to as *mut [u32; 6]) = [p, q, r, p, r, s];
                        to = to.add(6);
                    }
                }
            }
        }
        lists.indices = to.offset_from(lists.index) as usize;
    }
}

/// Tells each vertex which liquid it is of.
pub unsafe fn paint(skin: &mut Skin) {
    unsafe {
        let Skin { lists, count, coded, coded_vertices, near, .. } = skin;
        let kinds = core::slice::from_raw_parts(lists.kind, *count);
        let codes = core::slice::from_raw_parts_mut(lists.code, lists.vertices);
        lists.recoded = 0;
        let Some(kind) = kinds.first().map(|&k| k as i32) else { return };
        if kinds.iter().all(|&k| k as i32 == kind) {
            if *coded == kind && lists.vertices <= *coded_vertices {
                return;
            }
            lists.recoded = 1;
            codes.fill(lists.codes[kind as usize]);
            *coded = kind;
            *coded_vertices = lists.vertices;
            return;
        }
        lists.recoded = 1;
        *coded = -1;
        for (v, code) in codes.iter_mut().enumerate() {
            let nearest = near.nearest(lists, *lists.position.add(v));
            *code = lists.codes[kinds[nearest] as usize];
        }
    }
}
