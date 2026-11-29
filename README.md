# ShortFuse — a Rubik's Cube solver

A fast, deterministic 3×3×3 Rubik's Cube solver, built for
[Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129).

[![Competition](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/NgademinSikil/makefun-rubiks-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/NgademinSikil/makefun-rubiks-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

## How it works

ShortFuse is an original implementation of Herbert Kociemba's two-phase
algorithm, written from scratch in plain JavaScript (Node built-ins only,
nothing installed):

- A cubie model of the cube (corner/edge permutation and orientation), with
  the face-turn move tables transcribed from the cube's geometry.
- Coordinates — twist, flip, slice, corner and edge permutations — with move
  tables and breadth-first pruning tables built at run time, so the search
  knows how far every partial state is from the solved cube.
- An iterative-deepening search that finds a solution, then keeps hunting
  for a shorter one until a fixed node budget is spent. The budget is counted
  in nodes, never in wall-clock time, so two runs write the same bytes.
- Every cube is solved twice: forwards, and from its inverse — the inverse
  search often finds a shorter route, and its solution inverted solves the
  original. The shorter of the two is kept.
- Before writing, each solution is replayed on a fresh cube and only written
  if the cube ends solved.

## Results on the practice set

| | |
|---|---|
| Practice score (kit scorer) | **686,184 / 1,000,000** |
| House baseline | 564,967 |
| Mean solution length | 19.0 moves (worst 21) |
| Instances solved | 10 / 10 |
| Run time | ~26 s for the whole set (limit 60 s) |

## Running it

```sh
node main.ts   # reads /input/<id>/cube.txt, writes /output/<id>/solution.txt
```

Input is a 54-letter Kociemba facelet string (faces U, R, F, D, L, B).
Output is one line of moves separated by spaces, half-turn metric
(`U`, `U2`, `U'` each count as one move).

## Files

- `main.ts` — the whole solver (cube model, tables, search, driver)
- `LICENSE` — MIT

---

Built for [make.fun](https://make.fun/r/ds1567x3?ref=ds1567x3) by @ngademin.
