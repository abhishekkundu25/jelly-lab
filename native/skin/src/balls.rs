//! Drops that touch nothing are balls. As such they are rounder than a grid could make them, and cost less.

use crate::lane::{F, cbrt, sqrt};
use crate::{Room, Skin};

/// Balls with few triangles for a spray, and with more.
const VERTICES: [usize; 3] = [12, 42, 162];
const FACES: [usize; 3] = [20, 80, 320];
/// How many drops can have the second and the third of them.
const MOST: [usize; 2] = [1000, 120];

#[derive(Clone, Copy)]
struct Shape {
    vertex: *mut [f32; 4],
    normal: *mut [i16; 4],
    face: *mut [u32; 3],
    /// How much larger it has to be, because its faces cut off some of the ball.
    larger: f32,
}

pub struct Balls([Shape; 3]);

impl Balls {
    pub unsafe fn new(room: &mut Room) -> Balls {
        unsafe {
            let mut shapes = [0, 1, 2].map(|k| Shape { vertex: room.take(VERTICES[k]), normal: room.take(VERTICES[k]), face: room.take(FACES[k]), larger: 1.0 });
            let g = 1.618_034;
            let corners = [[-1.0, g, 0.0], [1.0, g, 0.0], [-1.0, -g, 0.0], [1.0, -g, 0.0], [0.0, -1.0, g], [0.0, 1.0, g], [0.0, -1.0, -g], [0.0, 1.0, -g], [g, 0.0, -1.0], [g, 0.0, 1.0], [-g, 0.0, -1.0], [-g, 0.0, 1.0]];
            let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
            for (i, c) in corners.into_iter().enumerate() {
                *shapes[0].vertex.add(i) = unit(c);
            }
            for (i, face) in faces.into_iter().enumerate() {
                *shapes[0].face.add(i) = face;
            }
            for k in 1..3 {
                let [from, to] = [shapes[k - 1], shapes[k]];
                core::ptr::copy_nonoverlapping(from.vertex, to.vertex, VERTICES[k - 1]);
                split(to.vertex, VERTICES[k - 1], core::slice::from_raw_parts(from.face, FACES[k - 1]), to.face);
            }
            for (k, shape) in shapes.iter_mut().enumerate() {
                let at = |i: u32| *shape.vertex.add(i as usize);
                let mut volume = 0.0;
                for f in 0..FACES[k] {
                    let [a, b, c] = (*shape.face.add(f)).map(at);
                    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6.0;
                }
                shape.larger = cbrt(4.0 / 3.0 * core::f32::consts::PI / volume);
                for i in 0..VERTICES[k] {
                    *shape.normal.add(i) = at(i as u32).map(|v| (v * 32767.0) as i16);
                }
            }
            Balls(shapes)
        }
    }
}

fn unit([x, y, z]: [f32; 3]) -> [f32; 4] {
    let long = sqrt(x * x + y * y + z * z);
    [x / long, y / long, z / long, 0.0]
}

/// Makes four faces of each, with new vertices in the middle of the edges.
unsafe fn split(vertex: *mut [f32; 4], mut count: usize, faces: &[[u32; 3]], out: *mut [u32; 3]) {
    unsafe {
        for (f, &[a, b, c]) in faces.iter().enumerate() {
            let mut middle = |i: u32, j: u32| {
                let (p, q) = (*vertex.add(i as usize), *vertex.add(j as usize));
                let m = unit([p[0] + q[0], p[1] + q[1], p[2] + q[2]]);
                let known = (0..count).find(|&k| (0..3).all(|a| ((*vertex.add(k))[a] - m[a]).abs() < 1e-3));
                known.unwrap_or_else(|| {
                    *vertex.add(count) = m;
                    count += 1;
                    count - 1
                }) as u32
            };
            let (ab, bc, ca) = (middle(a, b), middle(b, c), middle(c, a));
            for (k, face) in [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]].into_iter().enumerate() {
                *out.add(4 * f + k) = face;
            }
        }
    }
}

pub unsafe fn draw(skin: &mut Skin) {
    unsafe {
        let Skin { groups, lists, balls, most_vertices, .. } = skin;
        let k = MOST.iter().filter(|&&most| groups.lones <= most).count();
        let Shape { vertex, normal, face, larger } = balls.0[k];
        for &i in core::slice::from_raw_parts(groups.lone, groups.lones) {
            let i = i as usize;
            let from = lists.vertices;
            if from + VERTICES[k] > *most_vertices {
                return;
            }
            let radius = cbrt(*lists.volume.add(i) * 0.238_732_4) * larger;
            let at = *lists.place.add(i);
            let (middle, size) = (F::new(at[0], at[1], at[2], 0.0), F::all(radius));
            for v in 0..VERTICES[k] {
                (middle + size * F::load(vertex.add(v) as *const f32)).store(lists.position.add(from + v) as *mut f32);
            }
            core::ptr::copy_nonoverlapping(normal, lists.normal.add(from), VERTICES[k]);
            let to = lists.index.add(lists.indices) as *mut [u32; 3];
            for f in 0..FACES[k] {
                *to.add(f) = (*face.add(f)).map(|v| v + from as u32);
            }
            lists.vertices += VERTICES[k];
            lists.indices += 3 * FACES[k];
            for a in 0..3 {
                lists.low[a] = lists.low[a].min(at[a] - radius);
                lists.high[a] = lists.high[a].max(at[a] + radius);
            }
        }
    }
}
