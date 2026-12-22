# The same motion from less arithmetic

Track "propagator". All code is in `bench/research/propagator/`. Every table names the command that prints it. Lengths are in units of 5 cm. "Error" is the largest distance of any node from the reference over the whole run. The tolerance is 0.004 (0.2 mm).

## 1. Summary

| Mechanism | Verdict | Error | Cost against the reference |
| --- | --- | --- | --- |
| Linear propagator of the frame map | Dead above a motion of about 0.03 to 0.05 | 0.068 at a motion of 0.23 | Dense: 28 times **more** operations |
| Reduced quadratic frame map with a self-test (idea A as built) | Works between inputs, but does not track in general | Settles near 0.006 under repeated hits. Fails in `stretch` (0.11). | Per taken-over frame: 7 times fewer operations and 5.6 times less time with node positions, 100 and 59 times for the step alone. Whole session: 1.1 to 1.5 times less time. |
| Exact linear part, frozen remainder | Passes its falsifying test | 0.0009 with the foot nailed, 0.0031 with the real foot, at 3 evaluations per frame | Not built as a fast solver. Derived: no gain in full dimension, perhaps 3 times in reduced form |
| Leaping over sweeps | Dead as a speedup | Passes 4 of 5 protocol scenes, 2 of 5 held-out scenes | 1.03 to 1.28 times fewer sweeps, 0.93 to 1.26 times faster |
| Larger steps with an implicit volume term | Dead as built | Unstable at 6, 4, 3 and 2 sweeps per frame | None |
| The solver's own differential equation | Explains the solver, gives no speedup | 0.0023 at a motion of 0.23 | Needs more sweeps, not fewer |

Three findings matter outside this track:

1. **The order of the sweep is part of the jelly.** The same solver with another cell order misses the tolerance 12 to 55 times over (section 3).
2. **Contact memory is what defeats precomputation.** With the foot nailed down, the reduced model and the frozen remainder both stay within the tolerance or close to it. The slipping foot breaks them.
3. **Nothing here gives a factor of 1000.** The only large reduction in arithmetic is about 100 times, for a frame between inputs, before node positions are written.

## 2. The system

The reference advances a lattice of hexahedral cells by one Gauss-Seidel sweep per substep, with `tau` = 1/720 s and 12 substeps per frame. No multipliers are kept. A cell takes about 758 floating point operations. For the pudding (668 cells, 996 nodes, 3072 contact points):

    668 cells x 12 substeps x 758 = 6.1 MFLOP per frame, plus about 0.8 for contacts = 6.9 MFLOP

The state between frames is `s = (x, v, c)` with 2988 positions, 2988 velocities and 4008 creep strains: 9984 numbers. Each contact point also has a load, an anchor and a grip. They are not in `s`, and that turns out to be the difficulty.

Write one frame as `s' = F(s)` and let `s0` be the settled jelly.

## 3. What kind of map is it?

### Few modes are enough to show the motion

`node bench/research/propagator/modes.ts` projects each run on its own best modes. This is a lower bound: no linear basis of that size does better in the mean, and a real method does not know the run beforehand.

| Modes | 4 | 8 | 12 | 16 | 32 | 64 | 96 | Needed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| land | 0.0382 | 0.0083 | 0.0062 | 0.0019 | 0.0001 | 0.0000 | 0.0000 | 16 |
| wobble | 0.0220 | 0.0110 | 0.0060 | 0.0035 | 0.0009 | 0.0002 | 0.0001 | 16 |
| poke | 0.0254 | 0.0109 | 0.0087 | 0.0029 | 0.0008 | 0.0002 | 0.0000 | 16 |
| stretch | 0.1318 | 0.0646 | 0.0681 | 0.0526 | 0.0279 | 0.0043 | 0.0020 | 96 |

Removing the rigid motion first does not change the counts.

### Few modes survive a frame

`spectrum.ts` runs Arnoldi iteration (depth 400) on finite differences of `F` at `s0`, stuck foot included. The counts repeat from a second random start, to within 2.

| Multiplier larger than | 0.95 | 0.9 | 0.8 | 0.5 |
| --- | --- | --- | --- | --- |
| pudding | 6 | 11 | 91 | 172 |
| cube | 8 | 16 | 97 | 185 |
| dome | 4 | 6 | 88 | 176 |

The visible oscillations lie between 3 and 14 Hz. A dense cluster of real multipliers near 0.875 looks like creep relaxation (`exp(-1/60/0.1)` = 0.846 for the pure creep time). About 90 modes are needed to follow the slow decay after a kick.

### It is linear only for small motion

`linearity.ts` scales the response to a very weak kick and compares it with stronger kicks. Sleep is switched off.

| Pudding, pushed sideways: largest motion | 0.013 | 0.026 | 0.052 | 0.104 | 0.23 | 0.46 |
| --- | --- | --- | --- | --- | --- | --- |
| Error of the linear map | 0.0007 | 0.0034 | 0.0105 | 0.0259 | 0.0682 | 0.143 |
| Share of the motion | 5% | 13% | 20% | 25% | 29% | 31% |

The share levels off. A smooth map would have an error that grows with the square of the motion. One-sided contact and slip explain an error that grows with the motion itself, and the worst nodes are mostly at the foot or at corners that carry little mass. With the foot nailed down, the same kick (motion 0.24) gives 0.0117 for the linear map instead of 0.0688 (section 5).

The cube stays linear further (0.0012 at a motion of 0.054). For the dome pushed sideways the comparison says nothing: its contacts chatter already at the weak kick that serves as the unit.

Dense propagators are out on cost as well. `9984^2` = 1.0e8 multiply-adds per frame are about 28 times the work of the solver.

### The solver is far from converged, and that is the jelly

`substeps.ts` runs the reference with other substep counts, and `order.ts` with other orders of the cells.

| Error | land | wobble | stretch | poke |
| --- | --- | --- | --- | --- |
| 8 substeps instead of 12 | 0.0300 | 0.0671 | 0.2483 | 0.0276 |
| 24 substeps instead of 12 | 0.0413 | 0.0651 | 3.9113 | 0.0487 |
| Order reversed | 0.0734 | 0.0870 | 0.1374 | 0.0718 |
| Eight colours | 0.0669 | 0.0669 | 0.2222 | 0.0771 |
| Order shuffled | 0.0653 | 0.0673 | 0.1440 | 0.0462 |

**A solver that sweeps in the order of a graph colouring cannot claim tracking**, whatever its precision. It is another jelly by our own standard.

### Its own differential equation

Backward error analysis asks which equation a method solves exactly. With the foot nailed down and a motion of 0.23 (`own-equation.ts`, `sweep-equation.ts`):

| Equation | Error, pudding |
| --- | --- |
| The material as written | 0.0822 |
| The reference with 96 substeps | 0.0741 |
| The material, with strain rate looked ahead by `tau` | 0.0558 |
| `x'' = alpha(x, v)`, where `alpha` is the acceleration that one real sweep of length `tau` gives | 0.0023 |

So the reference integrates a smooth equation accurately. The equation contains the unfinished sweep and not only the material. It cannot be written without the sweep, and integrating it took more sweeps than the reference uses. Our searches found no modified-equation analysis of a one-sweep XPBD step. They were shallow, so this is no claim of novelty.

## 4. Idea A: a reduced frame map

### Status in the literature

We apply a known idea, a low-rank linear propagator, to an unconverged XPBD step including its contact state, and we measure how far it tracks the solver. The closest work is low-rank Koopman deformables ([Chang26] in [prior art](prior-art.md)). Because the linear map fails at ordinary amplitudes, we add products of coordinates, which is operator inference on a quadratic manifold ([Jain17], [Geelen23]). This makes it a fit to trajectories and no longer the Jacobian that the group set out to use. The corrections and the self-test below are standard devices: a constant disturbance estimate, as in offset-free predictive control, and a back-test.

### Model

With an orthonormal basis `P` (from 300 random kicks of up to 10 units/s, 60 frames each), coordinates `z`, and `q(z)` the 136 products of pairs of the first 16 coordinates:

    z' = L z + Q q(z) + b
    x  = x0 + D z + E K q(z) + r

`L, Q, E, K` come from ridge regression. `b` and `r` are zero in the plain model.

### Error against cost and number of modes

`node bench/research/propagator/curve.ts pudding`. Forty unseen kicks from the settled state, hand-over 6 frames after the kick, errors up to frame 60. Reference: 1032 microseconds per frame in the same run. Apple M6, one core.

| Model | Error, median | p90 | Below 0.004 | Step, us | Node positions, us | Faster with positions | Step alone | MB |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 16 linear | 0.0086 | 0.0260 | 35% | 0.5 | 19 | 53x | 2092x | 1.5 |
| 32 linear | 0.0049 | 0.0259 | 38% | 1.2 | 37 | 27x | 887x | 2.9 |
| 64 linear | 0.0046 | 0.0207 | 48% | 3.0 | 74 | 13.5x | 341x | 5.9 |
| 128 linear | 0.0034 | 0.0136 | 53% | 9.6 | 142 | 6.8x | 108x | 11.9 |
| 32 with products | 0.0049 | 0.0123 | 40% | 3.0 | 57 | 17x | 341x | 3.2 |
| 64 with products | 0.0031 | 0.0121 | 60% | 6.8 | 90 | 11x | 151x | 6.2 |
| 128 with products | 0.0027 | 0.0093 | 65% | 17.6 | 167 | 5.6x | 59x | 12.2 |
| 200 with products | 0.0022 | 0.0077 | 70% | 36.8 | 236 | 3.8x | 28x | 19.1 |

These factors hold only while the reduced model runs. The columns must be read together: no row is both fast and within the tolerance for all kicks. In operations, 128 modes with products take 0.068 MFLOP for the step and 0.86 for the node positions, against 6.9.

Precomputation takes 80 to 110 s per mould, measured while other work ran on the machine, for one material and one contact state. A freshly cut piece therefore has no model.

### Error against amplitude

Same command. Training kicks went up to 10.

| Kick | 0.5 | 1 | 2 | 4 | 7 | 10 | 14 | 20 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Largest motion, median | 0.0045 | 0.0086 | 0.017 | 0.034 | 0.059 | 0.084 | 0.118 | 0.169 |
| 128 linear: median error | 0.0010 | 0.0011 | 0.0014 | 0.0022 | 0.0041 | 0.0049 | 0.0076 | 0.0113 |
| 128 linear: below 0.004 | 100% | 100% | 100% | 70% | 50% | 40% | 30% | 23% |
| With products: median error | 0.0010 | 0.0010 | 0.0013 | 0.0019 | 0.0037 | 0.0045 | 0.0063 | 0.0098 |
| With products: below 0.004 | 100% | 100% | 100% | 88% | 53% | 50% | 30% | 23% |

Outside the trained range the products do harm: at a kick of 20 the p90 is 0.112 with them and 0.048 without.

### The worn foot

The table above restarts every kick from the trained state. In use, nobody puts the jelly back. After a few hits its foot has slipped, and one second after a hit the pudding is up to 0.016 away from the trained rest state. `worn.ts` gives 60 hits in a row:

| Below 0.004 | Pudding, from frame 6 | 12 | 20 | Cube, from frame 6 | 12 | 20 |
| --- | --- | --- | --- | --- | --- | --- |
| Plain | 5% | 5% | 10% | 2% | 3% | 5% |
| Corrected | 20% | 73% | 82% | 35% | 75% | 83% |
| Trained on worn jellies, corrected | 7% | 52% | 87% | 13% | 70% | 83% |

The correction uses frames that the real solver has just computed. `r` is the leftover of the projection at hand-over and holds the shift outside the modes. `b` is the mean defect of the reduced step over the last 8 frames and holds the shift inside. Right after a hit, `b` is an average over too few frames: corrected from frame 2, the median error is 0.049, worse than 0.014 without correction. Training on worn jellies did not help before frame 20.

### Self-test and hand-over

The gate needs no oracle. A trial starts from a watched frame, runs six frames beside the real solver and is compared with it. The score is the larger of the trial error and `kappa` times the departure from the trained state. `kappa` and the threshold are calibrated on 80 other hits so that 95% of the hand-overs it allows stay below 0.004 up to frame 60. On these calibration hits it lets through 82% to 83% of the trials.

On hand-back, contact points that still touch must get the grip that the film would have gained meanwhile. Without that, `stretch` ends at 0.32 instead of 0.11.

`session.ts` plays 40 hits in a row, 20 to 80 frames apart, against an uninterrupted reference:

| | Pudding | Cube | Dome |
| --- | --- | --- | --- |
| Frames on the reduced model | 70% | 76% | 70% |
| Median error, first 10 hits | 0.0068 | 0.0047 | 0.0058 |
| Median error, last 10 hits | 0.0065 | 0.0059 | 0.0068 |
| p90 / largest | 0.0149 / 0.0307 | 0.0074 / 0.0091 | 0.0144 / 0.0244 |
| Hits below 0.004 | 10% | 5% | 3% |
| Reference, ms per frame | 0.933 | 0.946 | 0.918 |
| Mixed, ms per frame | 0.819 | 0.630 | 0.634 |

An earlier run that differed only in the grip rule gave 0.575 against 0.870 ms for the pudding, so the times have a spread of that size. The gain is small for two reasons: 24% to 30% of the frames are still real, and watching a real frame costs a projection on top of it.

The error does not grow with the number of hits, but it settles at about 0.3 mm. The calibration promised 95% per hand-over and the session delivers 3% to 10% per hit, because calibration compares with the same foot. Each hand-back leaves anchors that differ slightly, and the foot never forgets them. That is the main open problem of this method.

### Whole scenes

`reduced-scenes.ts`, then once with `holdout`. The method was frozen in commit `42ba43f` before the held-out run.

| Scene | Hand-over at frame | Frames on the reduced model | Error | Tracks |
| --- | --- | --- | --- | --- |
| land | 33 | 82% | 0.0035 | yes |
| wobble | 21 | 37% | 0.0099 | no |
| stretch | 21 | 5% | 0.1071 | no |
| poke | 21 | 30% | 0.0031 | yes |
| rest | 21 | 91% | 0.0060 | no |
| held out: soft ring | 63 | 25% | 0.0133 | no |
| held out: firm bear | never | 0% | 0 | only because the real solver did all the work |
| held out: pulled star | never | 0% | 0 | the same |
| held out: halved heart | 21 | 11% | 0.0018 | yes |
| held out: fine pudding | not run | | | training data would need several GB |

For the firm bear, calibration found no threshold that keeps 95% of the hand-overs good, and the gate stayed shut. That is the behaviour we want from it, but it is no speedup. In `land` and `rest` the reference sleeps for most of the frames counted here, so nothing is saved there either.

Why `stretch` fails was checked with a smaller model and a throwaway script, before the grip rule was added. A state error of 0.0014 at frame 30, together with a wrong contact memory, grew to 0.28 while the cube was pulled and released. With the true contact memory and the same state error it was at most 0.027 at the frames checked. That fits the amplification that the literature track measured.

## 5. Exact linear part, frozen remainder

This is the falsifying experiment of [prior art](prior-art.md), section 6: exponential time differencing [Cox02] applied to the discrete solver. One substep is `S(u) = a u + n(u)`, with `u` the departure from rest and `a` the Jacobian there. The linear part is advanced exactly. `n` is evaluated at a few substeps of a frame, at the method's own state, and extrapolated by a polynomial through the last `order` evaluations.

`frozen-remainder.ts` (foot nailed down) and `frozen-contact.ts` (real foot), two kicks of strength 9:

| Evaluations per frame, order | Nailed, pudding | Nailed, dome | Real foot, pudding | Real foot, dome |
| --- | --- | --- | --- | --- |
| None (linear) | 0.0117 | 0.0042 | 0.0688 | 0.0373 |
| 1, order 1 | 0.0182 | 0.0024 | 0.0338 | 0.0218 |
| 2, order 1 | 0.0079 | 0.0012 | 0.0162 | 0.0075 |
| 3, order 1 | 0.0047 | 0.0007 | 0.0101 | 0.0036 |
| 3, order 2 | 0.0026 | 0.0005 | 0.0055 | 0.0021 |
| **3, order 3** | **0.0009** | **0.0003** | **0.0031** | **0.0019** |
| 6, order 3 | 0.0001 | 0.0000 | 0.0016 | 0.0005 |

The idea was to be dead if three evaluations could not stay below 0.004 in the clamped bed. They can, with order 3. For the real foot, contacts are solved in every substep and only the remainder of the cells is frozen. With contacts inside the remainder, three evaluations are unstable or miss by far (0.0657), and six give 0.0097.

`sampled-remainder.ts` takes the remainder from a few cells by regression (foot nailed down, 3 evaluations, order 3):

| Remainder from | Error of `n` per substep, unseen states | Two kicks of 9 | Worst of four random kicks |
| --- | --- | --- | --- |
| Nothing | | 0.0172 | 0.0055 |
| All 668 cells | 0 | 0.0014 | 0.0006 |
| All cells, cut to 120 modes | | 0.0026 | 0.0014 |
| 13 cells | 5.6e-5 | 0.0049 | 0.0023 |
| 33 cells | 3.2e-5 | 0.0022 | 0.0027 |
| 67 cells | 1.9e-5 | 0.0049 | 0.0019 |

The second kill criterion asked for about 1e-5 per frame from 10% of the cells. We measure 1.9e-5 per substep, so it is **not met**. End to end, 33 cells still stay within the tolerance on all five runs. More cells did not always do better, so this one case does not establish a safe number.

What it would save, derived and not measured:

- In full dimension, applying `a` for one substep costs about as much as a sweep. There is no gain.
- In reduced form, `a` is cheap, but the 157 nodes at the foot must be decoded and projected in every substep. With 64 modes that leaves about 3 times fewer operations, and at 200 modes nothing.
- Solving the contacts on sampled points might give 3 to 7 times. Nobody has tested whether sampled contacts track.

## 6. Leaping over sweeps

### Derivation

For an elastic mode one reference substep reads

    x(j+1) = nu (2 x(j) - x(j-1)),   0 < nu < 1,

the free prediction shrunk by the implicit sweep. After `a` real sweeps, a leap over `b` more is a fixed combination of `x(-1) ... x(a)`. The weights are exact for polynomials in time up to a given degree, and otherwise the minimax fit over all `nu`. They contain no jelly and no scene. This is projective integration [Gear03] with weights fitted to the recurrence of this solver.

**Limit.** Start at rest from `x = 1`. After `a` sweeps every combination is a polynomial `p` of degree at most `a` in `nu`. With `n = a + b`, slow modes require `p(1) = 1` and `p'(1) = n(n+1)/2`. If no mode may exceed its starting amplitude, then `|p| <= 1` on [0, 1], and Markov's inequality on that interval gives `p'(1) <= 2 a^2`. Hence

    n (n + 1) <= 4 a^2,

and at most about half of the sweeps can be skipped. A method that lets modes grow briefly by a factor `C` is bounded by `4 C a^2` instead. The tool is the standard one for stability limits of integrators. [Poly25] may contain a close relative; we have not read it.

### Result

With the foot nailed down, skipping a third of the sweeps (4 real, 2 skipped, order 3) gives 0.0028 and 0.0031. Skipping 40% gives 0.0199. With real contacts a gate refuses the leap when two designs disagree by more than a tolerance, or when more than 4 contact points change their hold. The setting (4+2, 1e-4) was chosen on three scenes made for that (`leap-tune.ts`). Early exploration had also looked at the protocol scenes, and the rule that lets a quiet jelly sleep was added after a first run on them.

`leap-scenes.ts`, then once with `holdout`:

| Scene | Error | Sweeps saved, factor | Measured time, factor |
| --- | --- | --- | --- |
| land | 0.0009 | 1.06 | 1.11 |
| wobble | 0.0029 | 1.23 | 1.08 |
| stretch | **0.0291** | 1.14 | 0.96 |
| poke | 0.0033 | 1.17 | 1.02 |
| rest | 0.0010 | 1.03 | 0.93 |
| held out: soft ring | **0.0087** | 1.28 | 1.26 |
| held out: firm bear | **0.0202** | 1.20 | 1.03 |
| held out: pulled star | **0.0916** | 1.10 | 1.01 |
| held out: halved heart | 0.0003 | 1.05 | 1.01 |
| held out: fine pudding | 0.0001 | 1.05 | 1.03 |

It fails three of five held-out scenes and saves almost nothing. Even the limit of the derivation is only a factor of 2. Dead.

## 7. Larger steps with an implicit volume term

The bulk modulus is about 43 times the shear modulus, so pressure waves (about 150 units/s, against 23 for shear) looked like the reason for 720 substeps. `big-steps.ts` removes them with a Schur complement of the volume term around fewer sweeps. Every variant at 6, 4, 3 and 2 sweeps per frame is unstable for both moulds, even at the weakest kick. The blow-up starts at corner nodes that carry 5% of a cell's mass. The volume term is therefore not the only obstacle. Other mass distributions were not tried. The mechanism itself is a standard pressure projection.

## 8. Dead ends

- Delaying positions instead of velocities in the own equation: unstable.
- Leaps by plain extrapolation, one sweep in two or two in four: unstable.
- Leaps in free fall jumped through the touchdown until points about to touch were counted.
- Features for lifting and sliding feet, and cubic products, in the reduced map: no better on unseen kicks (exploration, no script kept).
- Handing over by representation error alone: after a few hits only 11% to 17% of the frames qualified.
- Four sweeps per substep as a "converged" comparison: meaningless here, because without multipliers every sweep adds force.

## 9. Not verified

- Nothing ran on a GPU or in WebAssembly. Many jellies of one shape would turn the reduced step into one dense matrix product, which suits a GPU, but no such figure was measured.
- The fast solver of section 5 does not exist. Its operation counts are estimates.
- Training was measured for three moulds at the default material. Training times were taken outside the benchmark lock.
- A coarse lattice with fitted stiffness, suggested in the brief, was not tested.
- Tears, tools, grabs and several bodies always run on the real solver.
- The literature searches of this track were shallow. "Not found" means exactly that.

## 10. What to try next

1. **Give the reduced state a contact memory.** Everything above fails at the foot. Keep the foot nodes and their contact points in full, and reduce only the body above them (a Craig-Bampton split, which is textbook material). The kill test is offline: with the true forces at the foot as input, does the reduced body stay below 0.004 over 40 hits in a row? Derived ceiling for one jelly: about 3 times fewer operations, or up to 7 if the contact points can be sampled.
2. **Do not decode on the CPU.** Node positions take 90% of the time of a reduced frame. If the vertex shader reads the coordinates and the shapes, what remains is the step.
3. **Judge the session error by eye.** 0.3 mm that does not grow may be invisible. That would be a change of protocol, and the group has to decide it before anybody measures against it.

## References

Keys such as [Chang26] and [Cox02] are resolved in [prior art](prior-art.md). In addition:

- [Gear03] Gear, Kevrekidis. Projective Methods for Stiff Differential Equations. SIAM J. Sci. Comput. 24(4), 2003.
- [Jain17] Jain et al. A Quadratic Manifold for Model Order Reduction of Nonlinear Structural Dynamics. 2017. https://arxiv.org/abs/1610.09902
- [Geelen23] Geelen, Wright, Willcox. Operator Inference for Non-Intrusive Model Reduction with Quadratic Manifolds. https://arxiv.org/abs/2205.02304
- [Poly25] Polynomial Inequalities and Optimal Stability of Numerical Integrators. https://arxiv.org/abs/2503.24232

We know these four from search results and abstracts, not from a full reading.
