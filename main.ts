// ShortFuse — a Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261129.
// An original implementation of Herbert Kociemba's two-phase algorithm: a cube model in
// cubie form, coordinates (twist, flip, slice, corner/edge permutations) with move and
// pruning tables built at run time, and an iterative-deepening search that keeps hunting
// for shorter solutions until a fixed node budget is spent. Deterministic: the search
// counts nodes, never the clock, so two runs write the same bytes.
// Each cube is solved twice: forwards, and from its inverse (the inverse search often
// finds a shorter route, and its solution inverted solves the original). The shorter
// of the two is kept.
// Node 22 runs node /bot/main.ts: plain JavaScript, built-ins only, nothing installed.
// Reads /input/<id>/cube.txt (54-letter Kociemba facelet string), writes
// /output/<id>/solution.txt (moves separated by spaces, half-turn metric).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const FACES = 'URFDLB';
export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- cube model
// Corners URF UFL ULB UBR DFR DLF DBL DRB (0..7); edges UR UF UL UB DR DF DL DB
// FR FL BL BR (0..11). A state is {cp, co, ep, eo}: cp/ep where each cubie sits,
// co/eo its twist/flip. A face turn is a permutation of the cubies plus orientation
// changes; the six quarter turns below are the cube's geometry, face order U R F D L B.

const BASIC_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

const _scp = new Int8Array(8);
const _sco = new Int8Array(8);
const _sep = new Int8Array(12);
const _seo = new Int8Array(12);

/** A fresh solved state (plain arrays, so table builders can reuse it). */
export function freshState() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

/** Applies one quarter turn of face f (0..5) to st, in place. */
export function applyFace(st, f) {
  const cp = st.cp, co = st.co, ep = st.ep, eo = st.eo;
  const mcp = BASIC_CP[f], mco = BASIC_CO[f], mep = BASIC_EP[f], meo = BASIC_EO[f];
  for (let i = 0; i < 8; i++) { _scp[i] = cp[mcp[i]]; _sco[i] = (co[mcp[i]] + mco[i]) % 3; }
  for (let i = 0; i < 12; i++) { _sep[i] = ep[mep[i]]; _seo[i] = (eo[mep[i]] + meo[i]) % 2; }
  for (let i = 0; i < 8; i++) { cp[i] = _scp[i]; co[i] = _sco[i]; }
  for (let i = 0; i < 12; i++) { ep[i] = _sep[i]; eo[i] = _seo[i]; }
  return st;
}

/** Applies move number m (face x 3 + power: 0 quarter, 1 half, 2 counter-quarter). */
export function applyMove(st, m) {
  const f = (m / 3) | 0;
  const n = (m % 3) + 1;
  for (let k = 0; k < n; k++) applyFace(st, f);
  return st;
}

export function isSolved(st) {
  for (let i = 0; i < 8; i++) if (st.cp[i] !== i || st.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (st.ep[i] !== i || st.eo[i] !== 0) return false;
  return true;
}

/** The inverse cube: undoing it undoes the cube. Corner twists flip, edge flips stay. */
export function invertCube(st) {
  const inv = freshState();
  for (let i = 0; i < 8; i++) { inv.cp[st.cp[i]] = i; inv.co[st.cp[i]] = (3 - st.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[st.ep[i]] = i; inv.eo[st.ep[i]] = st.eo[i]; }
  return inv;
}

/** The inverse of a move list: reversed order, each move inverted (quarter turns swap). */
export function invertMoves(moves) {
  return moves.slice().reverse().map((m) => {
    const f = (m / 3) | 0, p = m % 3;
    return f * 3 + (p === 0 ? 2 : p === 2 ? 0 : 1);
  });
}

// ---------------------------------------------------------------- facelets
// The facelet string is Kociemba's: 54 letters, faces U R F D L B, nine facelets
// each, read row by row as the face is seen from outside with U up. The net:
//
//              U1 U2 U3
//              U4 U5 U6
//              U7 U8 U9
//    L1 L2 L3  F1 F2 F3  R1 R2 R3  B1 B2 B3
//    L4 L5 L6  F4 F5 F6  R4 R5 R6  B4 B5 B6
//    L7 L8 L9  F7 F8 F9  R7 R8 R9  B7 B8 B9
//              D1 D2 D3
//              D4 D5 D6
//              D7 D8 D9

const _f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [_f('U', 9), _f('R', 1), _f('F', 3)], [_f('U', 7), _f('F', 1), _f('L', 3)],
  [_f('U', 1), _f('L', 1), _f('B', 3)], [_f('U', 3), _f('B', 1), _f('R', 3)],
  [_f('D', 3), _f('F', 9), _f('R', 7)], [_f('D', 1), _f('L', 9), _f('F', 7)],
  [_f('D', 7), _f('B', 9), _f('L', 7)], [_f('D', 9), _f('R', 9), _f('B', 7)],
];
const EDGE_FACELET = [
  [_f('U', 6), _f('R', 2)], [_f('U', 8), _f('F', 2)], [_f('U', 4), _f('L', 2)], [_f('U', 2), _f('B', 2)],
  [_f('D', 6), _f('R', 8)], [_f('D', 2), _f('F', 8)], [_f('D', 4), _f('L', 8)], [_f('D', 8), _f('B', 8)],
  [_f('F', 6), _f('R', 4)], [_f('F', 4), _f('L', 6)], [_f('B', 6), _f('L', 4)], [_f('B', 4), _f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

/** The cubie state a facelet string names, or null when it names none a cube can be in. */
export function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const st = freshState();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const c1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const c2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === c1 && cc[2] === c2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    st.cp[i] = j;
    st.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    st.ep[i] = j;
    st.eo[i] = o;
  }
  return st;
}

/** A move string (moves separated by white space) as move numbers, or null. */
export function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

// ---------------------------------------------------------------- coordinates
// A permutation coordinate names a subset of pieces [lo..hi] among nPos positions:
// index = comb * m! + lehmer, where comb is the colexicographic rank of the set of
// positions the pieces occupy and lehmer the factorial-number rank of their order.
// fromEnd counts positions from the last one (the slice edges' coordinate does).

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800];
export function Cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) s = (s * (n - i)) / (i + 1);
  return s;
}

export function permGet(perm, lo, hi, nPos, fromEnd) {
  const m = hi - lo + 1;
  let a = 0, x = 0;
  const seq = new Array(m);
  if (!fromEnd) {
    for (let j = 0; j < nPos; j++) {
      const p = perm[j];
      if (p >= lo && p <= hi) { a += Cnk(j, x + 1); seq[x] = p; x++; }
    }
  } else {
    // Positions counted from the end for the combination part, but the pieces are
    // listed in ascending position order for the Lehmer part, so the solved state
    // (pieces in place) reads 0: seq[m-1-x] is the x-th piece found from the end.
    for (let j = nPos - 1; j >= 0; j--) {
      const p = perm[j];
      if (p >= lo && p <= hi) { a += Cnk(nPos - 1 - j, x + 1); seq[m - 1 - x] = p; x++; }
    }
  }
  let b = 0;
  for (let i = 0; i < m; i++) {
    let k = 0;
    for (let t = i + 1; t < m; t++) if (seq[t] < seq[i]) k++;
    b = b * (m - i) + k;
  }
  return a * FACT[m] + b;
}

export function permSet(perm, lo, hi, nPos, fromEnd, index) {
  const m = hi - lo + 1;
  const b0 = index % FACT[m];
  let a = (index / FACT[m]) | 0;
  const pos = new Array(m);
  let maxP = nPos - 1;
  for (let i = m - 1; i >= 0; i--) {
    let p = i;
    while (p + 1 <= maxP && Cnk(p + 1, i + 1) <= a) p++;
    pos[i] = p;
    a -= Cnk(p, i + 1);
    maxP = p - 1;
  }
  const rem = [];
  for (let v = lo; v <= hi; v++) rem.push(v);
  const seq = new Array(m);
  let bb = b0;
  for (let i = 0; i < m; i++) {
    const f = FACT[m - 1 - i];
    const d = (bb / f) | 0;
    bb -= d * f;
    seq[i] = rem.splice(d, 1)[0];
  }
  for (let j = 0; j < nPos; j++) perm[j] = -1;
  if (!fromEnd) {
    for (let i = 0; i < m; i++) perm[pos[i]] = seq[i];
  } else {
    // pos[] holds the from-the-end positions ascending; seq[] the pieces in
    // ascending position order, so seq[i] sits at the (m-1-i)-th from-end slot.
    for (let i = 0; i < m; i++) perm[nPos - 1 - pos[m - 1 - i]] = seq[i];
  }
  return perm;
}

/** Corner twist as a base-3 number over co[0..6] (co[7] follows from the sum). */
export function twistGet(co) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}
export function twistSet(co, v) {
  let s = 0;
  for (let i = 6; i >= 0; i--) { const d = v % 3; v = (v / 3) | 0; co[i] = d; s += d; }
  co[7] = (3 - (s % 3)) % 3;
}

/** Edge flip as a base-2 number over eo[0..10] (eo[11] follows from the parity). */
export function flipGet(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}
export function flipSet(eo, v) {
  let s = 0;
  for (let i = 10; i >= 0; i--) { const d = v % 2; v = (v / 2) | 0; eo[i] = d; s += d; }
  eo[11] = s % 2;
}

/** Parity of the corner permutation (0 even, 1 odd). */
export function cornerParity(cp) {
  let s = 0;
  for (let i = 1; i < 8; i++) for (let j = 0; j < i; j++) if (cp[j] > cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- tables
// Sizes: twist 3^7, flip 2^11, FRtoBR the 4 slice edges among 12 (C(12,4)*4!),
// URFtoDLF corners 0..5 among 8 (C(8,6)*6!), URtoDF edges 0..5 among the 8 UD
// spots (C(8,6)*6!), URtoUL / UBtoDF edges 0..2 / 3..5 among 12 (C(12,3)*3!).

export const N_TWIST = 2187;
export const N_FLIP = 2048;
export const N_FRTOBR = 11880;
export const N_SLICE = 495;
export const N_SLICE2 = 24;
export const N_URFTODLF = 20160;
export const N_URTODF = 20160;
export const N_URTOUL = 1320;
export const N_UBTODF = 1320;

/** Phase 2's moves: U U2 U' R2 F2 D D2 D' L2 B2 (quarter turns of U/D only). */
export const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

/** How the corner parity changes after a move: quarter turns flip it, half turns keep it. */
export const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];

/** The moves allowed after a move of face f: never the same face twice running, and
    opposite faces only in the order U D, R L, F B (they commute, so one order suffices). */
function nextMoves(moves, last) {
  const out = [];
  for (const m of moves) {
    const f = (m / 3) | 0;
    if (last === 6 || (f !== last && f !== last - 3)) out.push(m);
  }
  return Int8Array.from(out);
}
const ALL18 = Array.from({ length: 18 }, (_, m) => m);
export const NEXT1 = Array.from({ length: 7 }, (_, last) => nextMoves(ALL18, last));
export const NEXT2 = Array.from({ length: 7 }, (_, last) => nextMoves(MOVES2, last));

const T = { ready: false };

function setCoord(st, kind, i) {
  if (kind === 'twist') { twistSet(st.co, i); return; }
  if (kind === 'flip') { flipSet(st.eo, i); return; }
  if (kind === 'FRtoBR') { permSet(st.ep, 8, 11, 12, true, i); return; }
  if (kind === 'URFtoDLF') { permSet(st.cp, 0, 5, 8, false, i); return; }
  if (kind === 'URtoDF') { permSet(st.ep, 0, 5, 12, false, i); return; }
  if (kind === 'URtoUL') { permSet(st.ep, 0, 2, 12, false, i); return; }
  permSet(st.ep, 3, 5, 12, false, i); // UBtoDF
}

function getCoord(st, kind) {
  if (kind === 'twist') return twistGet(st.co);
  if (kind === 'flip') return flipGet(st.eo);
  if (kind === 'FRtoBR') return permGet(st.ep, 8, 11, 12, true);
  if (kind === 'URFtoDLF') return permGet(st.cp, 0, 5, 8, false);
  if (kind === 'URtoDF') return permGet(st.ep, 0, 5, 12, false);
  if (kind === 'URtoUL') return permGet(st.ep, 0, 2, 12, false);
  return permGet(st.ep, 3, 5, 12, false); // UBtoDF
}

/** A move table: for every value of a coordinate, the value after each of the 18 moves. */
function buildMoveTable(kind, size) {
  const table = new Int32Array(size * 18);
  const st = freshState();
  for (let i = 0; i < size; i++) {
    const base = freshState();
    st.cp = base.cp; st.co = base.co; st.ep = base.ep; st.eo = base.eo;
    setCoord(st, kind, i);
    for (let f = 0; f < 6; f++) {
      for (let k = 0; k < 3; k++) {
        applyFace(st, f);
        table[i * 18 + f * 3 + k] = getCoord(st, kind);
      }
      applyFace(st, f); // the fourth quarter turn restores the state
    }
  }
  return table;
}

/** A pruning table by breadth-first search from the solved value: the fewest moves
    (of the given list) that reach each value. Queue-based, so each state is expanded once. */
function buildPruning(size, moves, next) {
  const table = new Int8Array(size).fill(-1);
  const q = new Int32Array(size);
  let qh = 0, qt = 0;
  table[0] = 0;
  q[qt++] = 0;
  while (qh < qt) {
    const s = q[qh++];
    const d = table[s];
    for (let k = 0; k < moves.length; k++) {
      const j = next(s, moves[k]);
      if (j >= 0 && j < size && table[j] < 0) { table[j] = d + 1; q[qt++] = j; }
    }
  }
  return table;
}

/** Builds every table once. */
export function initTables() {
  if (T.ready) return T;
  T.twist = buildMoveTable('twist', N_TWIST);
  T.flip = buildMoveTable('flip', N_FLIP);
  T.FRtoBR = buildMoveTable('FRtoBR', N_FRTOBR);
  T.URFtoDLF = buildMoveTable('URFtoDLF', N_URFTODLF);
  T.URtoDF = buildMoveTable('URtoDF', N_URTODF);
  T.URtoUL = buildMoveTable('URtoUL', N_URTOUL);
  T.UBtoDF = buildMoveTable('UBtoDF', N_UBTODF);
  // merge[urtoul * 336 + ubtodf]: the URtoDF value of the state the two halves name.
  // Inside the subgroup both halves live among the 8 UD spots, so each is under 336.
  T.merge = new Int32Array(336 * 336);
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      const a = freshState();
      const b = freshState();
      permSet(a.ep, 0, 2, 12, false, x);
      permSet(b.ep, 3, 5, 12, false, y);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) { v = -1; break; }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : permGet(b.ep, 0, 5, 12, false);
    }
  }
  // Phase 1: the fewest moves to fix the twist / the flip, given which edges sit in
  // the slice. The slice after a move depends only on the slice before it, so the
  // slice edge order (24 of them) is fixed to 0 here and only its set is tracked.
  T.sliceTwist = buildPruning(N_SLICE * N_TWIST, ALL18, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = buildPruning(N_SLICE * N_FLIP, ALL18, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.FRtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  // Phase 2: the fewest phase-2 moves to fix the corner / the edge permutation, given
  // the slice edges' order and the corner parity.
  T.sliceURFtoDLFParity = buildPruning(N_SLICE2 * N_URFTODLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / (2 * N_SLICE2)) | 0;
    return (T.URFtoDLF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceURtoDFParity = buildPruning(N_SLICE2 * N_URTODF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const c = (i / (2 * N_SLICE2)) | 0;
    return (T.URtoDF[c * 18 + m] * N_SLICE2 + T.FRtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
  return T;
}

export function tables() {
  return initTables();
}

// ---------------------------------------------------------------- the search
// Two-phase search: phase 1 brings the cube into the subgroup <U, D, R2, F2, L2, B2>
// (twist 0, flip 0, slice edges in the slice) by iterative deepening; for every
// phase-1 solution, phase 2 searches inside the subgroup. The first solution found
// is kept, then the search goes on for shorter ones until the node budget is spent.

export function solveCube(cube, maxLength, nodeBudget) {
  initTables();
  const flip0 = flipGet(cube.eo);
  const twist0 = twistGet(cube.co);
  const frtobr0 = permGet(cube.ep, 8, 11, 12, true);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube.cp);
  const urftodlf0 = permGet(cube.cp, 0, 5, 8, false);
  const urtoul0 = permGet(cube.ep, 0, 2, 12, false);
  const ubtodf0 = permGet(cube.ep, 3, 5, 12, false);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => {
    const a = T.sliceFlip[flip * N_SLICE + slice];
    const b = T.sliceTwist[twist * N_SLICE + slice];
    return a > b ? a : b;
  };
  const dist2 = (urtodf, urftodlf, frtobr, parity) => {
    const a = T.sliceURtoDFParity[(urtodf * N_SLICE2 + frtobr) * 2 + parity];
    const c = T.sliceURFtoDLFParity[(urftodlf * N_SLICE2 + frtobr) * 2 + parity];
    return a > c ? a : c;
  };

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodeBudget) { stop = true; return false; }
    const d = dist2(urtodf, urftodlf, frtobr, parity);
    if (togo === 0) return d === 0;
    if (d > togo) return false;
    const next = NEXT2[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, T.URtoDF[urtodf * 18 + m], T.URFtoDLF[urftodlf * 18 + m], T.FRtoBR[frtobr * 18 + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.URFtoDLF[urftodlf * 18 + m];
      frtobr = T.FRtoBR[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = T.URtoUL[urtoul * 18 + m];
      ubtodf = T.UBtoDF[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    if (urtodf < 0) return;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, frtobr, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodeBudget) { stop = true; return; }
    const d = dist1(flip, twist, slice);
    if (togo === 0) {
      // The last phase-1 move must not be a phase-2 move: that solution is also
      // found with a shorter phase 1, so skipping it loses nothing.
      if (d === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (d > togo) return;
    const next = NEXT1[last];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, T.flip[flip * 18 + m], T.twist[twist * 18 + m], (T.FRtoBR[slice * 24 * 18 + m] / 24) | 0, (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, flip0, twist0, slice0, 6);
  return { moves: best, nodes: spent };
}

// ---------------------------------------------------------------- driver

/** Nodes spent on one cube in one direction before moving on. Fixed work, never the
    clock. Each cube is solved forwards and from its inverse, so a cube costs twice
    this; at 20M a direction the whole set runs in about twenty seconds here, well
    inside the 60-second wall. */
export const NODES_PER_CUBE = 20000000;

function main() {
  initTables();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = cubeFromFacelets(facelets);
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const fwd = solveCube(cube, 22, NODES_PER_CUBE).moves;
    const inv = solveCube(invertCube(cube), 22, NODES_PER_CUBE).moves;
    let moves = fwd;
    if (inv !== null) {
      const back = invertMoves(inv);
      if (moves === null || back.length < moves.length) moves = back;
    }
    if (moves === null) {
      // No solution inside either budget: an empty answer keeps the format valid
      // (0 points for this cube) and the run alive for the rest of the set.
      console.error(`${id}: no solution found, answering empty`);
      moves = [];
    }
    // Safety net: replay the moves on a fresh cube; a wrong answer is never written.
    const check = cubeFromFacelets(facelets);
    for (const m of moves) applyMove(check, m);
    if (!isSolved(check)) throw new Error(`${id}: solution does not solve the cube`);
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
