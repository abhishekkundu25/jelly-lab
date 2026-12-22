# Run ahead and roll back

Idea B. Jelly that nobody touches has a known future. Another core can compute it ahead of time while the page only copies node positions. An input makes the prepared future wrong, so it is thrown away and the solver restarts from a checkpoint of the frame on screen.

This removes work from the page's main thread. It does not remove work: throughput is unchanged, or lower because of wasted futures.

## Kill test

`node bench/research/speculation/run.ts` plays each scene to its middle, copies the whole state of the reference solver, and then computes the untouched second half twice: from the live state and from the copy. Apple M6, one core, Node 26, medians per frame.

| Scene | Physics step, ms | Copy of the nodes, ms | Checkpoint, ms | Replay |
| --- | --- | --- | --- | --- |
| land | 0.006 | 0.0002 | 0.22 | exact |
| wobble | 0.89 | 0.0002 | 0.15 | exact |
| stretch | 1.16 | 0.0002 | 0.15 | exact |
| poke | 0.017 | 0.0002 | 0.13 | exact |
| stack | 4.11 | 0.0005 | 0.34 | exact |
| chop | 2.78 | 0.0007 | 0.42 | exact |
| rest | 0.017 | 0.0002 | 0.09 | exact |

The jelly in `land`, `poke` and `rest` sleeps for most of the second half, so those medians show an idle solver.

## Verdict: survives

- The solver is deterministic and has no hidden state outside its object graph: a rollback is exact to the bit in all seven scenes.
- While jelly moves by itself, the physics share of main thread time falls by a factor of several thousand.
- A wrong guess costs one checkpoint restore and one step. For one jelly that is about 1 ms on the worker, plus the message.

## What this does not show

- The copy was timed in a loop with warm caches, from memory of the same thread. In a page the data arrives from another core. Expect microseconds, not fractions of one.
- The whole main thread does not get thousands of times faster. Surface deformation (0.45 ms for one jelly) and draw calls stay, unless the rendering track moves them.
- While a hand holds the jelly, every frame brings an input and there is no future to prepare. Then this is an ordinary worker, with one frame of latency or a wait.
- Nothing was built in the app yet. Cuts, tears and sounds react to solver events, and would have to be replayed at the right frame.
