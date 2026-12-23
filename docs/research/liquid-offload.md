# Loose liquid on another thread

Loose liquid took three quarters of the page's script while a jelly poured. This study asks whether another thread can do it, although a page without SharedArrayBuffer reads an answer only after its frame is over, so that liquid is shown a frame late.

Milliseconds are script on the main thread per frame, paced at 60 frames per second: Apple M6, headless Chrome 159, 1200x800 at 2 pixels, quality High, old and new in turn, a fresh browser per run. "Live" is commit `7b6522a`. The clock of the processor changes with the load, so compare only within a table.

## 1. Where the time goes

Live, a honey cube in 4 and in 16 pieces, mean per frame:

| | 4 pieces | 16 pieces |
| --- | --- | --- |
| Solver | 1.54 | 1.91 |
| Surface, grids and maps for the picture | 1.33 | 1.62 |
| What is in open pockets | 0.31 | 0.57 |
| Puddle | 0.11 | 0.16 |
| Snapshots for the rewind | 0.01 | 0.01 |

The solver alone is less than half, so all of it has to move. That is also simpler: volume then has one owner, and nothing can be lost on the way between threads.

## 2. Can a frame of delay be seen?

We drew the liquid of the step before with the jelly of this one, with a clock of our own, so that the jelly was the same to the bit in all versions, and compared each frame. Pixels that differ from live by more than 40 of 255, mean per frame of 760x620:

| Scene | A frame late | Late, but moved along |
| --- | --- | --- |
| Halves thrown apart and together | 13800 | 8500 |
| An open cup dragged and thrown | 9700 | 5600 |
| Slow pour | 1800 | 1700 |

The numbers hardly tell what the pictures do. **Late liquid shows:** a gap opens between a strand and the jelly it hangs on, and jelly that moves towards liquid swallows it, with specks of honey on its face. **Moved along, it does not.** What still differs is where highlights lie on liquid that changes fast. Liquid inside a pocket is a grid in the space of the piece, so it is never late there.

Moving works like this. The solver knows for each particle the two nearest walls, whose they are, and how fast it is (`cling.rs`). Each vertex of the surface gets a mean of that from the particles around it (`carry.rs`). The page adds the vertex's own speed, and the way that its pieces have gone since, by how near their walls are. A vertex never gets closer to a wall than it was, or drops would dive into it. With one piece per vertex, liquid between two halves that close had a ragged edge. With two it has none.

## 3. What do the messages cost?

A page that did nothing else sent the surfaces of all jelly (22,000 and 41,000 vertices) and got a mesh of 11,000 vertices, the grids, a chart and a snapshot back: 0.2 to 0.5 ms per frame, with all that belongs to it. That is a tenth of the 3.3 ms that it saves. Blocks of memory go to and fro and are used again. What never changes of a pocket, and the surfaces of jelly that stands still, are sent once.

## 4. The worker that is there, or one of its own?

We gave the jelly's worker as much to do per frame as liquid needs. On a fast computer the jelly's steps ahead were never late. With both threads three times slower, a jelly in 16 pieces lost 50 of 120 steps. So liquid has a worker of its own. It starts when somebody first picks a filling, which adds 112 kB of compressed download then, and 9 kB before.

## 5. The design

- **`Liquids` is one piece of code** that runs in either place. `RemoteLiquids` (page) hands everything over at the first cut of a pocket. `Keeper` (worker) steps it, and makes the surface.
- **Closed pockets go on in the page as well,** with the same code, so their level is never late. The worker only corrects their volume.
- **Mail is numbered.** At most two letters are unanswered. When the worker is slower than that, steps are put together, and the page moves the last surface along for up to 1/20 s. Answers from before a rewind or a new game do not count.
- **Cuts** are divided once, by the page, which needs the parts for the picture at once. The worker gets the result.
- **Snapshots** come a frame after they are asked for. Until then the page has a ticket, and the worker remembers what belongs to it, so a rewind can begin at any moment.
- **When the worker falls silent** for 120 frames, or fails, liquid goes on in the page from the last snapshot, with everything done again that has happened since. Before the worker is ready, or without one, all is as it was.
- **The thermostat** lives in the worker and measures that core. Larger particles may take 9 ms there instead of 7.

## 6. Results

Four rounds in turn, the median of each. Frames were 60 per second unless noted. The phone has 390x780 at 3 pixels. Chrome slows only the page and not its workers, so the test slows both of them by hand, with the clock that they read.

| Desktop | Mean, live | now | p95, live | now | Worst, live | now |
| --- | --- | --- | --- | --- | --- | --- |
| Solid jelly | 1.42 | 1.34 | 3.3 | 3.4 | 4.4 | 4.0 |
| Filled, not cut | 1.68 | 1.65 | 3.4 | 3.4 | 4.4 | 4.4 |
| 4 pieces, pouring | 3.62 | 0.79 | 4.9 | 1.5 | 13.0 | 5.4 |
| 16 pieces, pouring | 4.82 | 1.28 | 7.9 | 2.9 | 9.7 | 9.1 |

| Phone, 4 times slower | Mean, live | now | p95, live | now | Worst, live | now |
| --- | --- | --- | --- | --- | --- | --- |
| Solid jelly | 0.78 | 0.82 | 2.7 | 2.7 | 4.2 | 4.6 |
| Filled, not cut | 0.95 | 0.95 | 2.7 | 2.8 | 3.1 | 3.3 |
| 4 pieces, pouring | 8.75 | 2.60 | 13.0 | 5.7 | 28.5 | 14.1 |
| 16 pieces, pouring (56 and 58 frames per second) | 9.55 | 6.25 | 25.4 | 12.8 | 46.8 | 34.6 |

Reading the answers happens outside the frame and adds 0.1 ms. The first two rows have no loose liquid and show how much the method scatters: a quiet page runs at a lower clock, so they can be slower than a busy one.

- **The first cut in a fresh browser**, worst frame of 0.6 s: 20.4 to 8.5 ms, phone 29.6 to 13.0, WebKit 18.7 to 7.0. Liquid is seen as soon as before.
- **How old the liquid is that is shown:** one frame in 98% of the frames on a desktop. On the phone one frame in 80% with 4 pieces and in 60% with 16, else mostly two.
- **Same liquid.** The worker moves it as the page would, to the last bit, until it reaches the table (`tests/liquid.remote.test.ts`). There the puddle now goes around the jelly of this step, not of the one before.
- **It costs more in all.** While 4 pieces pour, the whole browser uses 14.3 instead of 10.3 ms of processor time per frame, and 15.2 instead of 10.7 with 16 pieces. The page has 3.0 ms less, and the worker 5.5. Of that, 0.6 is for finding how vertices move, and some for copies. The worker also runs at a lower clock, so the battery pays less than the 40% that time suggests. Nobody has measured how much. Without loose liquid nothing changes, and at rest nothing is sent.

## 7. Tried and dropped

- **The jelly a frame late as well.** Everything would fit, but the hand would feel it. Not built.
- **Giving way when the jelly's worker is late,** by sending liquid less mail. No change. At 4 times slower, that worker takes a break of 60 steps after the cut into 16 pieces in half of the runs, before in none. It is not the load: with a liquid worker at full speed it happens as often. The rule counts late frames, and frames are shorter now.

## 8. Not checked

Real phones, their heat and battery, displays with 120 Hz, and Firefox.
