/**
 * Small, dependency-free linear algebra kernel for the econometric engine.
 *
 * All functions operate on plain 2D arrays (number[][]) or 1D arrays and
 * return new arrays; inputs are never mutated. Designed for the small,
 * dense systems encountered in OLS, Markov-switching, NARDL, and small
 * TVP-VAR estimation. Not intended for large sparse problems.
 *
 * Numerical safety: singular or near-singular matrices throw a descriptive
 * error so callers can report "estimation failed / not identified" rather
 * than producing silent garbage.
 */

export type Matrix = number[][];
export type Vector = number[];

export function isMatrix(m: unknown): m is Matrix {
  return Array.isArray(m) && m.length > 0 && m.every(r => Array.isArray(r) && r.every(Number.isFinite));
}

export function isVector(v: unknown): v is Vector {
  return Array.isArray(v) && v.length > 0 && v.every(Number.isFinite);
}

export function rows(m: Matrix): number { return m.length; }
export function cols(m: Matrix): number { return m[0].length; }

export function zeros(r: number, c: number): Matrix {
  return Array.from({ length: r }, () => Array(c).fill(0));
}

export function ones(r: number, c: number): Matrix {
  return Array.from({ length: r }, () => Array(c).fill(1));
}

export function identity(n: number): Matrix {
  const m = zeros(n, n);
  for (let i = 0; i < n; i++) m[i][i] = 1;
  return m;
}

export function transpose(m: Matrix): Matrix {
  const r = rows(m), c = cols(m);
  const out = zeros(c, r);
  for (let i = 0; i < r; i++)
    for (let j = 0; j < c; j++) out[j][i] = m[i][j];
  return out;
}

export function multiply(A: Matrix, B: Matrix): Matrix {
  const ar = rows(A), ac = cols(A);
  const br = rows(B), bc = cols(B);
  if (ac !== br) throw new Error(`Matrix multiply dimension mismatch: ${ac} !== ${br}`);
  const out = zeros(ar, bc);
  for (let i = 0; i < ar; i++) {
    for (let k = 0; k < ac; k++) {
      const aik = A[i][k];
      if (aik === 0) continue;
      for (let j = 0; j < bc; j++) out[i][j] += aik * B[k][j];
    }
  }
  return out;
}

export function multiplyMV(A: Matrix, v: Vector): Vector {
  const ar = rows(A), ac = cols(A);
  if (v.length !== ac) throw new Error(`Matrix-vector dimension mismatch: ${ac} !== ${v.length}`);
  const out: Vector = Array(ar).fill(0);
  for (let i = 0; i < ar; i++) {
    let s = 0;
    for (let k = 0; k < ac; k++) s += A[i][k] * v[k];
    out[i] = s;
  }
  return out;
}

export function multiplyVM(v: Vector, A: Matrix): Vector {
  const ac = cols(A);
  if (v.length !== ac) throw new Error(`Vector-matrix dimension mismatch: ${v.length} !== ${ac}`);
  const ar = rows(A);
  const out: Vector = Array(ar).fill(0);
  for (let j = 0; j < ar; j++) {
    let s = 0;
    for (let k = 0; k < ac; k++) s += v[k] * A[k][j];
    out[j] = s;
  }
  return out;
}

export function dot(a: Vector, b: Vector): number {
  if (a.length !== b.length) throw new Error('Dot product length mismatch');
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Solve A x = b via Gaussian elimination with partial pivoting. */
export function solve(A: Matrix, b: Vector): Vector {
  const n = rows(A);
  if (cols(A) !== n) throw new Error('solve requires a square matrix');
  if (b.length !== n) throw new Error('solve dimension mismatch');
  // Build augmented matrix [A | b].
  const aug: Matrix = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    // Partial pivoting: find max absolute value in column at/below row col.
    let pivotRow = col;
    let maxVal = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(aug[r][col]);
      if (v > maxVal) { maxVal = v; pivotRow = r; }
    }
    if (maxVal < 1e-12) throw new Error('Matrix is singular or near-singular; system not identified.');
    if (pivotRow !== col) {
      const tmp = aug[col]; aug[col] = aug[pivotRow]; aug[pivotRow] = tmp;
    }
    const piv = aug[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = aug[r][col] / piv;
      for (let c = col; c <= n; c++) aug[r][c] -= factor * aug[col][c];
    }
  }

  // Back substitution.
  const x: Vector = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = aug[i][n];
    for (let j = i + 1; j < n; j++) s -= aug[i][j] * x[j];
    x[i] = s / aug[i][i];
  }
  return x;
}

/** Matrix inverse via Gauss-Jordan on [A | I]. */
export function inverse(A: Matrix): Matrix {
  const n = rows(A);
  if (cols(A) !== n) throw new Error('inverse requires a square matrix');
  const aug: Matrix = A.map((row, i) => [...row, ...(i === 0 ? [] : [])]);
  // Build [A | I].
  const full: Matrix = A.map((row, i) => [...row, ...Array(n).fill(0)]);
  for (let i = 0; i < n; i++) full[i][n + i] = 1;

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(full[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(full[r][col]);
      if (v > maxVal) { maxVal = v; pivotRow = r; }
    }
    if (maxVal < 1e-12) throw new Error('Matrix is singular or near-singular; cannot invert.');
    if (pivotRow !== col) {
      const tmp = full[col]; full[col] = full[pivotRow]; full[pivotRow] = tmp;
    }
    const piv = full[col][col];
    for (let c = 0; c < 2 * n; c++) full[col][c] /= piv;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = full[r][col];
      for (let c = 0; c < 2 * n; c++) full[r][c] -= factor * full[col][c];
    }
  }
  return full.map(row => row.slice(n));
}

/** Column vector from 1D array. */
export function col(v: Vector): Matrix {
  return v.map(x => [x]);
}

/** Flatten a column matrix to a 1D vector. */
export function uncol(m: Matrix): Vector {
  return m.map(row => row[0]);
}

/** Element-wise subtraction a - b. */
export function sub(a: Vector, b: Vector): Vector {
  if (a.length !== b.length) throw new Error('sub length mismatch');
  return a.map((v, i) => v - b[i]);
}

/** Sum of squares of a vector. */
export function sumSq(v: Vector): number {
  return v.reduce((s, x) => s + x * x, 0);
}

/** Clone a matrix. */
export function clone(m: Matrix): Matrix {
  return m.map(row => [...row]);
}
