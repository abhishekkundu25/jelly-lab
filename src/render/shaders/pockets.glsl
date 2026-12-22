// The pockets of liquid in jellies, written by cores.ts.
#define BLOBS 3
layout(std140) uniform Pockets {
  mat4 uForms[2 * MOULDS_IN_USE]; // for each form the places of its blobs, with the radius of a ring around the vertical, and their radii. The last column of the first is a ball around all of it
  mat4 uPockets[CORES];
};
#define TO_REST(core) mat3(uPockets[core]) // turns directions in the world into those at rest
#define FORM(core) int(uPockets[core][0].w + 0.5)
#define LIQUID(core) int(uPockets[core][1].w + 0.5)
#define FULLNESS(core) uPockets[core][2].w
#define LEVEL(core) uPockets[core][3] // the liquid is where dot(xyz, rest) < w
#define BALL(form) uForms[2 * (form)][3]
