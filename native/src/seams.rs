//! Finds the vertices that faced each other before a cut, and measures how far apart they are now.
//! `Seams` in src/geometry/seams.ts says what this is for, and gives each face a block of memory.

use crate::lane::{max, min, sqrt};
use crate::number::{Vector, dot, floor, minus, round, wide};
use core::arch::wasm32::*;
use core::slice::from_raw_parts_mut;

const REST_TOLERANCE: f64 = 0.035;
const CELL: f64 = REST_TOLERANCE * 2.0;
const OPEN: f64 = 1.0;
/// Faces further apart than this in the world are open, whatever their rest positions.
const REACH: f64 = 0.12;
/// Vertices face each other if the product of their rest normals is not above this.
const FACING: f64 = -0.5;
const NONE: u32 = u32::MAX;
/// Words of the set of cells near a face.
const NEARBY: usize = 512;
/// The same number is in src/geometry/seams.ts.
const MOST_FACES: usize = 1024;

/// The cut and torn faces of a body, at the start of its block. The lists follow each other behind it.
#[repr(C, align(64))]
struct Face {
    vertex_count: u32,
    /// Vertices on cut or torn faces, which are called spots here.
    count: u32,
    /// One less than the number of slots in the table of cells, which is a power of two.
    mask: u32,
    /// Whether a gap has changed since the last update.
    stale: u32,
    /// Lowest and highest corner, now and at rest.
    now: [Vector; 2],
    rest: [Vector; 2],
}

/// What a spot faces.
#[repr(C)]
#[derive(Clone, Copy)]
struct Partner {
    /// Number of the face, or NONE.
    face: u32,
    vertex: u32,
    rest_distance: f32,
}

/// The spots in one cell of rest space.
#[repr(C)]
#[derive(Clone, Copy)]
struct Cell {
    /// Or NONE for an empty slot of the table.
    key: u32,
    start: u32,
    end: u32,
}

/// Vectors as a list per axis, with room for a register that starts at the last of them.
type Axes = [&'static mut [f32]; 3];

struct Lists {
    face: &'static mut Face,
    position: &'static [[f32; 3]],
    normal: &'static [[f32; 3]],
    /// Per vertex of the body.
    gap: &'static mut [f32],
    // The rest is per spot. Those of a cell stand together, in the order of their vertices.
    partners: &'static mut [Partner],
    vertices: &'static mut [u32],
    keys: &'static mut [u32],
    rest: Axes,
    rest_normal: Axes,
    /// Where the spots were when the face was measured.
    now: Axes,
    table: &'static mut [Cell],
    /// A bit for each cell that touches one with a spot. A few others share their bits.
    nearby: &'static mut [u32],
}

static mut FACES: [*mut Face; MOST_FACES] = [core::ptr::null_mut(); MOST_FACES];

fn slots(count: usize) -> usize {
    (count + 1).next_power_of_two()
}

/// Bytes of a block. Positions and then normals of all vertices come after the first 128.
#[unsafe(no_mangle)]
pub extern "C" fn face_bytes(vertex_count: usize, count: usize) -> usize {
    const { assert!(size_of::<Face>() == 128) }
    size_of::<Face>() + vertex_count * (12 + 12 + 4) + count * (size_of::<Partner>() + 4 + 4) + 9 * 4 * (count + 3)
        + size_of::<Cell>() * slots(count) + 4 * NEARBY
}

unsafe fn lists(number: usize) -> Lists {
    unsafe fn next<T>(at: &mut *mut u8, count: usize) -> &'static mut [T] {
        unsafe {
            let list = from_raw_parts_mut(*at as *mut T, count);
            *at = at.add(count * size_of::<T>());
            list
        }
    }
    unsafe {
        let face = &mut *FACES[number];
        let (vertex_count, count, slots) = (face.vertex_count as usize, face.count as usize, face.mask as usize + 1);
        let mut at = (face as *mut Face).add(1) as *mut u8;
        let at = &mut at;
        Lists {
            face,
            position: next(at, vertex_count),
            normal: next(at, vertex_count),
            gap: next(at, vertex_count),
            partners: next(at, count),
            vertices: next(at, count),
            keys: next(at, count),
            rest: [0; 3].map(|_| next(at, count + 3)),
            rest_normal: [0; 3].map(|_| next(at, count + 3)),
            now: [0; 3].map(|_| next(at, count + 3)),
            table: next(at, slots),
            nearby: next(at, NEARBY),
        }
    }
}

/// Where the vertex is that a spot faces.
#[inline(always)]
unsafe fn position_of(partner: &Partner) -> Vector {
    unsafe { wide(*(FACES[partner.face as usize].add(1) as *const [f32; 3]).add(partner.vertex as usize)) }
}

#[inline(always)]
fn read(axes: &Axes, i: usize) -> Vector {
    [axes[0][i] as f64, axes[1][i] as f64, axes[2][i] as f64]
}

fn write(axes: &mut Axes, i: usize, value: [f32; 3]) {
    for k in 0..3 {
        axes[k][i] = value[k];
    }
}

fn key_of(place: [i32; 3]) -> u32 {
    let [x, y, z] = place.map(|x| (x + 512) as u32 & 1023);
    x << 20 | y << 10 | z
}

fn place_at(key: u32) -> [i32; 3] {
    [key >> 20, key >> 10 & 1023, key & 1023].map(|x| x as i32 - 512)
}

fn place_of(rest: Vector) -> [i32; 3] {
    rest.map(|x| floor(x / CELL) as i32)
}

/// Word and bit of a cell in the set of those near a face.
#[inline(always)]
fn bit_of(key: u32) -> (usize, u32) {
    let h = key.wrapping_mul(0x9E3779B1) >> 18;
    ((h >> 5) as usize, 1 << (h & 31))
}

/// The slot of a cell in the table, or the one where it belongs.
#[inline(always)]
fn slot_of(table: &[Cell], key: u32) -> usize {
    let h = key.wrapping_mul(0x9E3779B1);
    let mut slot = (h ^ h >> 15) as usize & (table.len() - 1);
    while table[slot].key != key && table[slot].key != NONE {
        slot = (slot + 1) & (table.len() - 1);
    }
    slot
}

fn box_of(axes: &Axes, count: usize) -> [Vector; 2] {
    let [low, high] = [f64::INFINITY, f64::NEG_INFINITY];
    [
        core::array::from_fn(|k| axes[k][..count].iter().fold(low, |a, &b| min(a, b as f64))),
        core::array::from_fn(|k| axes[k][..count].iter().fold(high, |a, &b| max(a, b as f64))),
    ]
}

/// Tells where the block of a face is.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn place_face(number: usize, at: *mut u8) {
    unsafe { FACES[number] = at as *mut Face }
}

/// Fills the block of a new face. The other lists are those of its whole body.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn make_face(
    number: usize, vertex_count: usize, count: usize, rest: *const [f32; 3], normal: *const [f32; 3], kind: *const u8,
) {
    unsafe {
        let mask = slots(count) as u32 - 1;
        *FACES[number] = Face { vertex_count: vertex_count as u32, count: count as u32, mask, stale: 0, now: [[0.0; 3]; 2], rest: [[0.0; 3]; 2] };
        let mut l = lists(number);
        l.gap.fill(OPEN as f32);
        l.partners.fill(Partner { face: NONE, vertex: 0, rest_distance: 0.0 });
        l.table.fill(Cell { key: NONE, start: 0, end: 0 });
        let on_cut = || (0..vertex_count).filter(|&v| *kind.add(v) != 0);
        let key = |v: usize| key_of(place_of(wide(*rest.add(v))));
        for v in on_cut() {
            let key = key(v);
            let cell = &mut l.table[slot_of(l.table, key)];
            cell.key = key;
            cell.end += 1;
        }
        let mut total = 0;
        for cell in l.table.iter_mut() {
            let size = cell.end;
            (cell.start, cell.end) = (total, total);
            total += size;
        }
        for v in on_cut() {
            let key = key(v);
            let cell = &mut l.table[slot_of(l.table, key)];
            let i = cell.end as usize;
            cell.end += 1;
            l.vertices[i] = v as u32;
            l.keys[i] = key;
            write(&mut l.rest, i, *rest.add(v));
            write(&mut l.rest_normal, i, *normal.add(v));
        }
        l.face.rest = box_of(&l.rest, count);
        l.nearby.fill(0);
        for cell in l.table.iter().filter(|cell| cell.key != NONE) {
            let [x, y, z] = place_at(cell.key);
            for i in 0..27 {
                let (word, bit) = bit_of(key_of([x + i / 9 - 1, y + i / 3 % 3 - 1, z + i % 3 - 1]));
                l.nearby[word] |= bit;
            }
        }
    }
}

/// Must run after the positions of a face have changed and before `match_faces`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn measure_face(number: usize) {
    unsafe {
        let mut l = lists(number);
        for (i, &v) in l.vertices.iter().enumerate() {
            write(&mut l.now, i, l.position[v as usize]);
        }
        l.face.now = box_of(&l.now, l.vertices.len());
    }
}

fn apart(a: &[Vector; 2], b: &[Vector; 2], reach: f64) -> bool {
    (0..3).any(|k| a[0][k] > b[1][k] + reach || b[0][k] > a[1][k] + reach)
}

/// Finds partners in face `b` for the spots of `a`, and the other way round.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn match_faces(a: usize, b: usize) {
    unsafe {
        let (one, two) = (&*FACES[a], &*FACES[b]);
        if apart(&one.now, &two.now, REACH) || apart(&one.rest, &two.rest, 1.01 * REST_TOLERANCE) {
            return;
        }
        find_partners(a, b);
        find_partners(b, a);
    }
}

#[inline(always)]
fn length(d: Vector) -> f64 {
    sqrt(dot(d, d))
}

/// Looks for the best partner of one spot.
struct Seeker<'a> {
    other: &'a Lists,
    rest: Vector,
    normal: Vector,
    now: Vector,
    /// Nothing farther off at rest can be the best.
    reach: f64,
    /// The sum of the distances at rest and now.
    best: f64,
    /// A sum that is known to be there. What is above it cannot be the best.
    enough: f64,
    found: Option<Partner>,
}

impl Seeker<'_> {
    /// Tries the spots of a cell in turn. Only a better one replaces another.
    #[inline(always)]
    unsafe fn try_cell(&mut self, [start, end]: [u32; 2]) {
        unsafe {
            let [at, facing, now] = [self.rest, self.normal, self.now].map(|v| v.map(|x| f32x4_splat(x as f32)));
            let square_of = |d: [v128; 3]| f32x4_add(f32x4_add(f32x4_mul(d[0], d[0]), f32x4_mul(d[1], d[1])), f32x4_mul(d[2], d[2]));
            let load = |axes: &Axes, k: usize, i: usize| v128_load(axes[k].as_ptr().add(i) as *const v128);
            for four in (start as usize..end as usize).step_by(4) {
                // Single precision is off by far less than these margins.
                let away: [v128; 3] = core::array::from_fn(|k| f32x4_sub(load(&self.other.rest, k, four), at[k]));
                let product: [v128; 3] = core::array::from_fn(|k| f32x4_mul(load(&self.other.rest_normal, k, four), facing[k]));
                let square = square_of(away);
                let along = f32x4_add(f32x4_add(product[0], product[1]), product[2]);
                let limit = f32x4_splat((self.reach * self.reach * 1.0001) as f32 + 1e-20);
                let good = v128_and(f32x4_le(square, limit), f32x4_le(along, f32x4_splat(FACING as f32 + 1e-4)));
                if !v128_any_true(good) {
                    continue;
                }
                let gone: [v128; 3] = core::array::from_fn(|k| f32x4_sub(load(&self.other.now, k, four), now[k]));
                let score = f32x4_add(f32x4_sqrt(square), f32x4_sqrt(square_of(gone)));
                let good = v128_and(good, f32x4_le(score, f32x4_splat((min(self.best, self.enough) * 1.0001) as f32 + 1e-20)));
                let mut left = i32x4_bitmask(good) as u32;
                while left != 0 {
                    let i = four + left.trailing_zeros() as usize;
                    left &= left - 1;
                    if i < end as usize {
                        self.try_spot(i);
                    }
                }
            }
        }
    }

    #[inline(always)]
    fn try_spot(&mut self, i: usize) {
        if dot(self.normal, read(&self.other.rest_normal, i)) > FACING {
            return;
        }
        let rest_distance = length(minus(read(&self.other.rest, i), self.rest));
        if rest_distance > REST_TOLERANCE {
            return;
        }
        let score = rest_distance + length(minus(read(&self.other.now, i), self.now));
        if score < self.best {
            self.best = score;
            self.reach = min(self.reach, score);
            self.found = Some(Partner { face: 0, vertex: self.other.vertices[i], rest_distance: rest_distance as f32 });
        }
    }
}

/// The 27 cells around one, looked up when they are first needed.
struct Around<'a> {
    table: &'a [Cell],
    place: [i32; 3],
    ranges: [Option<[u32; 2]>; 27],
}

impl Around<'_> {
    #[inline(always)]
    fn range(&mut self, [i, j, k]: [i32; 3]) -> [u32; 2] {
        let Around { table, place, .. } = *self;
        *self.ranges[(13 + 9 * i + 3 * j + k) as usize].get_or_insert_with(|| {
            let cell = &table[slot_of(table, key_of([place[0] + i, place[1] + j, place[2] + k]))];
            [cell.start, cell.end]
        })
    }
}

unsafe fn find_partners(number: usize, other_number: usize) {
    unsafe {
        let face = lists(number);
        let other = lists(other_number);
        let within = |p: &Vector, around: &[Vector; 2], reach: f64| (0..3).all(|k| !(p[k] < around[0][k] - reach || p[k] > around[1][k] + reach));
        let mut around = Around { table: other.table, place: [0; 3], ranges: [None; 27] };
        let (mut key, mut is_near) = (NONE, false);
        for (i, partner) in face.partners.iter_mut().enumerate() {
            if face.keys[i] != key {
                key = face.keys[i];
                let (word, bit) = bit_of(key);
                let low = place_at(key).map(|x| x as f64 * CELL - 1.01 * REST_TOLERANCE - 1e-6);
                is_near = other.nearby[word] & bit != 0
                    && (0..3).all(|k| other.face.rest[1][k] >= low[k] && other.face.rest[0][k] <= low[k] + CELL + 2.02 * REST_TOLERANCE + 2e-6);
                if is_near {
                    around = Around { table: other.table, place: place_at(key), ranges: [None; 27] };
                }
            }
            if !is_near {
                continue;
            }
            let (now, rest) = (read(&face.now, i), read(&face.rest, i));
            if !within(&now, &other.face.now, REACH) || !within(&rest, &other.face.rest, 1.01 * REST_TOLERANCE) {
                continue;
            }
            let mut best = f64::INFINITY;
            if partner.face != NONE {
                let known = position_of(partner);
                best = partner.rest_distance as f64 + length(minus(known, now));
            }
            let normal = read(&face.rest_normal, i);
            let mut seeker = Seeker { other: &other, rest, normal, now, reach: min(best, REST_TOLERANCE), best, enough: best, found: None };
            // The best of the same cell is mostly the best of all.
            seeker.try_cell(around.range([0; 3]));
            // The eight cells around the nearest corner, less those that are out of reach.
            let middle = rest.map(|x| round(x / CELL));
            let is_far: [bool; 3] = core::array::from_fn(|k| (rest[k] - middle[k] * CELL).abs() > seeker.reach + 1e-6);
            if is_far != [true; 3] {
                // Equals are taken in the order of the cells, so all are tried again.
                seeker.enough = seeker.best;
                (seeker.best, seeker.found) = (best, None);
                for corner in 0..8 {
                    let step: [i32; 3] = core::array::from_fn(|k| middle[k] as i32 - (corner >> k & 1) - around.place[k]);
                    if (0..3).all(|k| step[k] == 0 || !is_far[k]) {
                        seeker.try_cell(around.range(step));
                    }
                }
            }
            if let Some(found) = seeker.found {
                *partner = Partner { face: other_number as u32, ..found };
            }
        }
    }
}

/// Opens the gaps towards a face that goes away.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn forget_face(number: usize, gone: u32) {
    unsafe {
        let Lists { face, gap, partners, vertices, .. } = lists(number);
        for (&v, partner) in vertices.iter().zip(partners) {
            if partner.face == gone {
                partner.face = NONE;
                gap[v as usize] = OPEN as f32;
                face.stale = 1;
            }
        }
    }
}

/// Measures the gaps of a face again. Returns the address of all gaps of its body, or 0 if none has changed.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn measure_gaps(number: usize) -> *const f32 {
    unsafe {
        let Lists { face, position, normal, gap, partners, vertices, .. } = lists(number);
        for (&v, partner) in vertices.iter().zip(partners) {
            if partner.face == NONE {
                continue;
            }
            let v = v as usize;
            let away = minus(position_of(partner), wide(position[v]));
            let across = dot(away, wide(normal[v])).abs();
            let now = min(OPEN, max(across, length(away) - 1.4 * partner.rest_distance as f64)) as f32;
            if now != gap[v] {
                gap[v] = now;
                face.stale = 1;
            }
        }
        if core::mem::replace(&mut face.stale, 0) == 0 { core::ptr::null() } else { gap.as_ptr() }
    }
}
