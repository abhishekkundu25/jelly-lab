# A coarser jelly that looks the same

Track "renormalise". All code is in `bench/research/renormalise/`. Lengths are in units of 5 cm.

## 1. Summary

Cells twice as wide with steps twice as long do about 1/12 of the elastic work. With the constants of the reference such a jelly is plainly another one: it passes 1 of 28 scenes. With the constants derived in section 3 it passes 11 of 28.

**It does not pass Lookalike as a whole.** Neither do harmless changes of the reference: with 8 substeps instead of 12 it passes 7 of 28, with 24 it passes 2. In 22 of 28 scenes the coarse jelly is closer to the reference than the worst harmless change is.

| Action | Coarse everywhere | Coarse, and fine under the hand |
| --- | --- | --- |
| Hit, all moulds (9 scenes) | 4 pass. Ring, star and bear lose their wobble too fast | the same |
| Drop (2) | 0 pass. Another bounce, and it ends 18 pixels off | the same |
| Material sweep, a hit (12) | 7 pass. The others miss by up to 1.2, apart from firmness 0.1 (3.3) | the same |
| Pull, stretch, push down (3) | 0 pass, by 1.0 to 14 | 2 pass, the slow stretch does not (6.8) |
| Poke (2) | 0 pass, by 1.2 and 3.0 | 0 pass, by 1.1 and 1.2 |
| Pile | fails, 6.5 | fails, 6.5 |
| Slice | fails, 1.4 | fails, 1.7 |
| Tear | **fails, 31** | passes |
| Smash | fails, 5.8 | passes |
| Small pieces | **fails, 14** | fails, 4.9 |

Numbers are shares of the limit: above 1 fails.

On one core the coarse solver takes 0.25 ms per frame for a jelly that wobbles, and the reference 0.86 ms: 3.5 times faster. The gain in cells and steps is 12, but contacts, which keep all points of the fine skin, do not shrink with the cells.

Held-out scenes, run once at the end: **0 of 5 pass** (section 6).

A by-product: the same rule on the cells of the reference allows 8 substeps instead of 12. It passes 13 of 28 scenes where 8 plain substeps pass 7, and takes 1.4 times less time.

Section 2 was committed before any measurement, and its limits were not changed. Two lines of its code were changed later: it looks up the body in every frame, and tells the solver before a cut, because a solver may now exchange a body for one with other cells.

## 2. The standard: Lookalike

Tracking (0.004 units for every node) stays as it is, and a coarse jelly fails it. Lookalike is a separate and weaker level. It asks one thing: **would a fair person who sees one jelly at a time call both the same jelly?**

The rule was fixed before measuring. It lives in `standard.ts`, and the scripts it is applied to in `scenes.ts`.

### What people see in a wobble

Schmidt, Paulun, van Assen and Fleming showed people objects that wobble. Frequency, amplitude and decay of the wobble together predicted how soft they looked (r = 0.94). Paulun and others found that for squeezed cubes the extent of the deformation decides. We know both from abstracts and search results, not from a full reading. So the rule compares exactly these quantities, and not the error of nodes.

### Lone jellies

The same input goes to the reference and to the other solver. Four signals are read from the visible skin: sway along the push, sway across it, height, and width at the belt. Every line below must hold.

| Quantity | Limit | Why |
| --- | --- | --- |
| Frequency of every visible wobble | 6% | The least change of speed people can tell is about 6% (Weber fraction, found in a search result and not read in full) |
| Its decay rate | 15% | Moves the envelope by at most 15% / e = 6% of its start |
| Peaks of each signal, both ways | 10% of its range, at least 3 pixels | Our choice |
| Each signal at rest | 2% of the height | Our choice, near what is quoted for lengths side by side |
| Time until nothing moves by 2 pixels | 15%, at least 0.15 s | Our choice |
| Held skin follows the hand, and greatest stretch | 5% of the way of the hand | Our choice |
| First touch of the table | 1 frame | Cannot be seen |
| Where it ends up | 10% of the way, at least 0.02 units | Our choice |
| Distance on the screen, rms over skin and frames | 5 pixels | 0.7% of the distance between two jellies side by side |
| The same in the worst frame | 15 pixels | |
| Angle between skin normals, rms | 3 degrees | Our choice. Highlights show it. |

Pixels are those of a window of 1440x900 with the camera of the app where it starts: 263 per unit. A wobble counts as visible if its signal moves by more than 4 pixels and one damped wave explains 90% of it.

### Crowds

Piles and pieces are chaotic, so runs cannot be compared one by one. Each solver makes 32 runs that start with a random nudge of up to 0.01 units/s. We compare number of pieces, largest piece, greatest height and spread, both after 0.5 s and at the end, and the time to rest. The means may differ by half a standard deviation of single runs of the reference, or by an amount that cannot be seen (2%, for time 15%).

At half a standard deviation, a viewer who uses this one number to tell two runs apart is right 64% of the time. The means are known to a quarter of a standard deviation, so the reference itself will miss a line now and then.

### Checks on the rule

A rule that everything passes is worthless, and so is one that nothing passes. Two groups of controls go through the same code, and their results are reported whatever they are. The limits are not changed afterwards.

- **Harmless changes** of the reference: its cells in reverse and in shuffled order, 8 and 24 substeps instead of 12, and a nudge. They should pass.
- **Changes that a player makes with a slider**: firmness and damping up and down by 0.1. They should fail.

A second verdict is given next to the first: whether the coarse jelly is closer to the reference than the worst harmless change is.

### What the rule cannot see

- Twist about the vertical axis, and dents that are small compared to the jelly, except through pixels and normals.
- Ripples that carry less than 10% of a signal.
- The course of single pieces in a crowd, jelly sinking into jelly, and the shape of a torn face.
- Sound, and the feel of moving a mouse. Only a person with the page `dev/twins.html` can judge that.
- Two jellies side by side in step. A viewer who compares them at the same moment sees a drift of phase that the rule allows.

### What the controls showed

| Harmless change | Passes of 28 | Mean share |
| --- | --- | --- |
| Nudge of 0.01 | 28 | 0.03 |
| Cells in shuffled order | 27 | 0.28 |
| Cells in reverse order | 23 | 0.28 |
| 8 substeps | 7 | 0.66 |
| 24 substeps | 2 | 0.74 |

Every change with a slider failed in all 6 scenes tried. So the rule separates, but it is strict: it notices the number of substeps, because the damping of the reference depends on it. "Slow stretch" fails for almost everything, since the jelly lets go of the table at another moment.

"Mean share" is the root mean square of all shares, each cut off at 3. It is not part of the rule and only ranks variants. In crowds, a second ensemble of the reference passes all scenes but touches the limit in the pile (1.0). 8 substeps fail pile (3.7), slice (1.8) and small pieces (2.9).

## 3. The rule

`renormalised(material, cellSize, dt)` in `solver/couplings.ts` gives the constants of a body, `cellTable` in `solver/cells.ts` those that differ from cell to cell, and `coarsen` in `solver/coarsen.ts` the lattice. h and t are cell width and step of the reference (0.17, 1/720), H and T the wide ones.

### Stiffness

The reference makes one Gauss-Seidel sweep over its cells per substep, and does not converge. That makes firm jelly softer than its constants say. A cell of stiffness C = 2 (shear + slow + viscosity / t) sees a long wave with

    M = C / (1 + C b),   b = t² V (B - W/2) / (16 h²)

V is its volume, W the sum of the inverse masses of its corners, and B the bound max(W, 4.5 max w) in the denominator of the reference. The half comes from the neighbours: in a uniform strain the forces on a node cancel, so what cells correct after each other gives back half of what each does alone. In a lattice of full cells b = t² / (4 h²). It depends on t/h only. **Growing cells and steps together keeps the softening.**

This does not hold at the edge, where nodes are light and softening is stronger, and a coarse jelly has far more edge. So each wide cell gets the denominator that gives it the mean M of the fine cells in it. The same formula covers other ratios of T and H.

### Damping

The sweep takes the forces at the place where the step would end, x + T v. That is a viscosity of (shear + slow) T on top of the material's. Keeping the sum gives

    viscosity' = viscosity - (shear + slow) (T - t)

For the hourglass modes half of that. The result is negative for most settings. The sum is not, and equals that of the reference. The denominators must keep the *old* viscosity. Otherwise the jelly gets 6 to 35% too stiff at firmness 1.

`dispersion.ts` checks both without simulating: it puts a plane wave through one sweep. Frequency and decay relative to the reference, for shear waves of 4.4 units in five directions:

| Firmness, damping | Constants of the reference | Rule, 2h 2t | Rule, 2h t | Rule, 3h 3t |
| --- | --- | --- | --- | --- |
| 0.1, 0 | 0.99-1.02, 1.97-2.06 | 1.02, 1.03-1.07 | 1.02, 1.04-1.10 | 1.05, 1.10-1.14 |
| 0.4, 0.25 | 0.99-1.01, 1.38-1.42 | 1.01, 1.02-1.04 | 1.02, 1.01-1.08 | 1.04, 1.05-1.07 |
| 0.7, 0 | 0.99-1.01, 1.97-2.04 | 1.00-1.02, 1.01-1.14 | 1.02-1.03, 1.04-1.33 | 1.03-1.04, 1.05-1.22 |
| 1, 0 | 0.99-1.01, 1.95-2.02 | 0.99-1.07, 0.95-1.16 | 1.04-1.12, 1.05-1.96 | 1.00-1.09, 0.97-1.23 |
| 1, 0.7 | 1.03-1.09, 1.54-1.73 | 0.98-1.18, 0.92-1.15 | 1.07-1.30, 1.06-2.01 | 0.98-1.21, 0.92-1.19 |

Wide cells with the *old* step are worse, because the damping of the sweep then depends on the direction in another way.

### Mass

Each fine node hands its mass to the wide corners by the weights with which they move it. Wide cells take the sum of the fine volumes, and the mean of the drag of nearly empty fine cells. This is the restriction of a Galerkin method, followed by lumping. A floor of 2% of a full node adds up to 1% to the mass.

### Bending

A bend of a wide cell is strain in the fine cells and bend in each of them. With s = H/h

    bending' = 1/3 (1 - 1/s²) (1 + slow/shear) + 1.5 / s²

each term softened like the fine cells are. At s = 2 that is about 0.62 instead of 1.5. The 1/3 is an estimate for solid jelly that hardly changes its volume; the theory gives 0.25 to 0.33. The jelly is taken to fill the wide cell even where it does not.

### Short waves

A chain of wide cells is softer to a wave of finite length by a squared sinc. All stresses grow by the ratio of the two for a wave of 2.4 units, twice the size of a mould: 4.8% at s = 2. Waves of 2, 2.4 and 3 units were tried on the tuning scenes, with a mean share of 0.692, 0.681 and 0.690. **This and the floors are the only numbers that were chosen by trying.** The ratio assumes h = 0.17.

### Contacts and hands

- A coarse body tests the contact points of the fine one. They are vertices of a skin that both share.
- A share taken in each substep (load 0.15, give 0.2, press 0.3, damping of the pull 0.12) becomes 1 - (1 - share)^(T/t).
- In every step the jelly falls by g T² before the table lifts it. The margin that counts as touching, 0.001, must grow by (T/t)². Without that the film under the foot covers 1.0 of 2.6 units of area, and jelly flies off when pulled.
- Everything given in seconds, creep and grip and waiting, stays.

## 4. Other widths

| Variant | Passes of 28 | Mean share |
| --- | --- | --- |
| Wide cells, constants of the reference, 6 substeps | 1 | 1.04 |
| The same, 12 substeps | 3 | 0.85 |
| **Rule, 2h, 6 substeps** | **11** | **0.68** |
| Rule, 2h, 8 substeps | 9 | 0.68 |
| Rule, 2h, 12 substeps | 8 | 0.77 |
| Rule, 2h, 4 substeps | 0 | 0.94 |
| Rule, 3h, 4 substeps | 0 | 1.15 |
| 2.5h, 4.8 substeps, own lattice, rule without the part per cell | 0 | 1.15 |
| Rule, cells of the reference, 8 substeps | 13 | 0.48 |
| The same, 6 substeps | 1 | 0.88 |
| The same, 4 substeps | 0, many blow up | 1.99 |

**Twice is the limit.** At three times a pudding is two and a half cells high, and its sway dies twice as fast. The row for 2.5h was measured before the last changes.

**Wide cells only inside** save too little. If only blocks of 8 full cells are merged, the number of cells falls by 1.04 (ring, bear) to 1.48 (cube), and the fine cells at the edge still dictate the step. Not built.

## 5. Where a hand comes in

Where coarse fails is clear: a grip pulls on nodes twice as far apart, tears start elsewhere, and small pieces have a handful of cells. So `solver/adaptive.ts` hands over:

- **Coarse** is all jelly of at least 60 wide cells that nobody touches. The world runs 6 substeps.
- **Fine** is what is held, near a tool, half cut, or cut less than 0.5 s ago, and every smaller piece. While such jelly moves, the world runs 8 substeps, with the rule on both kinds of cells.

`exchange` swaps the lattice of a body in the middle of a motion:

- *Wide to fine*: every fine node goes where the wide cell carries it. Lines stay lines, so **the skin does not move at all** (0.00 pixels in 12 tests). A frame later it is up to 1.6 pixels from a jelly that was not swapped, and 5 for a bear that lands.
- *Fine to wide*: least squares over the mass, for place and velocity. The skin jumps by 0.2 to 1.6 pixels rms while moving and 0.3 to 0.6 at rest, at most 10 at one point. The drawing hides this by fading the difference over 0.3 s.
- Creep, grip, load and anchors are carried over. The energy of motion changes by 7 to 23% for most, and 65% for a bear in the moment of landing, since the wide nodes are lumped. This does not show in the frame after.

A wide jelly must turn fine *before* it is cut. The caller has to ask for that (`focus`), and gets a new state object with the same id.

**Limit on pieces**: with 12 instead of 60 cells as the least, smash fails by 7.6 and small pieces by 5.1. So crowds of small pieces get nothing from coarse cells. They run 1.1 times faster than the reference, from 8 substeps alone.

### Does it blow up?

`soak.ts` plays roughly with three jellies in random materials, half of them without damping, for 120 runs of 5 s:

| Solver | Runs in which jelly rose above 12 units |
| --- | --- |
| **Reference** | **42** (greatest height 10^37) |
| Coarse | 0 |
| Fine cells, 8 substeps, rule | 28 |
| Adaptive | 0 |

The kicks are up to 9 units/s in each direction, once a second. **The reference itself is not safe there.** Whether a player can reach this was not tested. Nothing in these runs grabs or cuts, so for the adaptive solver they say nothing about its fine jelly.

## 6. Held-out scenes

Run once, after the last change to the solver. Greatest share of a limit, below 1 passes:

| Scene | 8 substeps | 24 substeps | Coarse | Rule, fine, 8 substeps | Adaptive |
| --- | --- | --- | --- | --- | --- |
| Soft ring | 1.4 | 1.6 | 3.4 | **passes** | 3.4 |
| Firm bear | 13.1 | 7.9 | 8.2 | 9.6 | 8.2 |
| Pulled star | 95.5 | 9.0 | 19.5 | 98.1 | 95.5 |
| Halved heart (crowd) | **passes** | **passes** | 4.1 | 2.4 | 3.3 |
| Fine pudding (cells of 0.06) | 526 | 6.3 | 2.2 | 4.7 | 2.2 |

- The star topples over in some solvers and not in others, 8 plain substeps included.
- The halves of the heart take 0.8 to 0.9 s to come to rest instead of 0.3 s. This is a fault of the rule and is not explained.
- With cells of 0.06, 8 plain substeps blow up. The rule was written for h = 0.17, and its factor for short waves is wrong here.
- The script cuts by itself, so the adaptive solver was cut while coarse.

## 7. Time

Milliseconds per frame, one core, `time.ts` under the lock, best of five runs over the first 90 frames. All variants are plain TypeScript copies of the reference.

| Scene | Reference | Coarse | Coarse, 12 substeps | Fine, 8 substeps | Adaptive |
| --- | --- | --- | --- | --- | --- |
| Wobble | 0.86 | 0.25 (3.5x) | 0.40 (2.2x) | 0.63 (1.4x) | 0.25 (3.5x) |
| Quick tug | 0.88 | 0.27 (3.3x) | 0.42 (2.1x) | 0.65 (1.4x) | 0.51 (1.7x) |
| Pile | 2.70 | 0.83 (3.2x) | 1.04 (2.6x) | 2.10 (1.3x) | 0.83 (3.3x) |
| Smash | 2.26 | 0.55 (4.1x) | 0.71 (3.2x) | 2.08 (1.1x) | 2.02 (1.1x) |
| Small pieces | 2.54 | 0.60 (4.2x) | 0.76 (3.4x) | 2.40 (1.1x) | 2.29 (1.1x) |

Cells per mould fall by 5.0 (bear) to 6.3 (heart). Times on the GPU were not measured.

## 8. What the GPU solver needs

Read from `src/gpu` at commit 2cd4d0a. Nothing there was changed or run. T is the new step, k = 720 T, so 2 for the coarse jelly.

**New input per body**, all in `Inherited` of the shape that `coarsen` returns: `nodeMass`, `cellVolume` (a plain `Body` works out others from `fill`), and the contact points of the fine body with their areas. **The number of contact points stays that of the fine jelly.**

**`plan.ts`, `cellTable`.** The table has room, and only its values change. Let `load = T² volume scale² stiffening`:

| Word | Now | Coarse |
| --- | --- | --- |
| 1, viscous | 2 viscosity / t + drag | 2 viscosity' / T + 2 shear / T · `cellDrag` |
| den | 1 + load · mobility · C | 1 + load · mobility · `softening` · C, where C keeps the *old* viscosity, over t |
| 2, 3 | from den | from the new den, and `mobility · softening` in word 3 too |
| 16 | 4 load | 4 load, with the new load |
| 17 | 4 load · mobility · (shear + viscous) | the same with the *old* viscosity over t, without `softening` |

`softening` and the bend stiffness are words 1 and 0 of `cellTable` in `solver/cells.ts`.

**`shader.ts`, two changes of code**

- Line 148, `vec2f(1.5, 0.05)`: 1.5 becomes a value of the cell, so the table needs one more word.
- Gradient and hourglasses share `viscous`. The hourglasses need their own: 2 viscosity'h / T + the same drag.

**Hard-wired to 720 substeps**

| Where | Value | Becomes |
| --- | --- | --- |
| `plan.ts` 7, `shader.ts` 50 | `SUBSTEP`, `DT` | T. This also carries lines 186, 187, 191, 192, 200, 256-273, 356-360, 388, 390 and in `field.ts` 86, 104, 107, 129 |
| `shader.ts` 133-135 | `SUBSTEP / 0.1` | T / 0.1 |
| 160 | `TOUCHING` 1e-3 | 1e-3 k² |
| 196 | load share 0.15 | 1 - 0.85^k, 0.2775 |
| 499, 343 | `SPAN` 6, and 12 | 3 and 6, the same time |
| `field.ts` 63 | `substeps` 12 | 6 |
| `schedule.ts` 32 | `USUAL_RUN` 12 | 6 |

Unchanged: `FILM` 0.05, friction 0.35 and 0.7, 150 of unfolding, 0.05 of warping, everything in seconds. The schedule must be made again for the wide lattice. With about 100 cells it has fewer cells that can run side by side, so its gain may be less than 12.

## 9. What failed

- **Constants of the reference on wide cells.** Right frequency, twice the numerical damping.
- **Only the viscosity corrected.** 6 of 28.
- **Measuring strain in the middle of the jelly** and not of the cell, for cells that are partly empty. It should have been more exact, but the sway then died faster still (mean share 0.73 against 0.68). Not understood.
- **Bend stiffness from the real spread of the jelly in each cell.** Slivers at the edge got floppy.
- **Half the denominator for the hourglasses too**, as for the gradient. Six of 32 piles blew up with fine cells and 8 substeps.
- **Thinner contact points of the wide cells' own.** 8 of 28 where the fine ones gave 13 at that stage.
- **Wide cells that are cut directly.** Tears fail by 31, and small pieces fly much less high.

Not solved: the wobble of thin or curved moulds (ring, star, bear) dies about 20 to 30% too fast. It does so with 12 substeps as well, so the cells cause it and not the step.

## 10. What is known already

Found by searching, and read as abstracts or summaries only.

- Coarse elements with constants of their own: Nesme and others (2009) and Kharevych and others (2009) homogenise the stiffness of what is inside a wide cell. Chen and others (2018) fit shape functions that need not be continuous.
- [Dynamics-aware coarsening](https://people.csail.mit.edu/desaic/projects/desdyn.html) (Chen, Levin, Matusik and Kaufman, 2017) is nearest to this work. It matches motion and not only rest, and names the damping of implicit Euler on coarse meshes as the obstacle.
- EigenFit (2019, doi 10.1145/3309486.3340248) corrects the lowest frequencies of a coarse mesh while it runs.

These assume a solver that converges. We did not find an analysis of one *unconverged* Gauss-Seidel sweep, with its softening and damping carried over to other cells. The search was short, so this is no claim of being first.

## 11. Not checked

- **No person has compared the two yet.** That is what `dev/twins.html` is for.
- No run on the GPU, and none in the solver in `src/physics`.
- Bodies of different kinds of cells in contact were run only inside the adaptive crowds.
- Coarse jelly under the black hole, the grinder, the spatula and the time stone.

## 12. How to run

    node bench/research/renormalise/check.ts            # copy of the solver = reference, to the last bit
    node bench/research/renormalise/dispersion.ts       # waves through one sweep
    node bench/research/renormalise/lone.ts all         # 28 scenes, all variants
    node bench/research/renormalise/crowds.ts           # 5 crowds, 32 runs each
    node bench/research/renormalise/handover.ts
    node bench/research/renormalise/soak.ts 120
    node bench/research/renormalise/time.ts
    npx vite build -c dev/twins.vite.ts                 # then serve .builds/renormalise-twins, page dev/twins.html
