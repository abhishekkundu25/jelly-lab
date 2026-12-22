# A coarser jelly that looks the same

Track "renormalise". All code is in `bench/research/renormalise/`. Lengths are in units of 5 cm.

## 1. Summary

To be written when the measurements are done. Section 2 was committed before any of them.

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
