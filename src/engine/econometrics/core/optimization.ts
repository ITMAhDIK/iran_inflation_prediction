/**
 * Derivative-free optimization (Nelder-Mead simplex) for maximum
 * likelihood estimation where a gradient is unavailable.
 *
 * Minimizes a scalar objective `f(x)`. Returns the best point found and
 * metadata about convergence. Used by the Markov-switching MLE.
 */

export interface OptimizeOptions {
  maxIter?: number;
  tolFun?: number;
  tolX?: number;
}

export interface OptimizeResult {
  x: number[];           // best parameters
  fval: number;          // objective at best point
  iterations: number;
  converged: boolean;
  message: string;
}

const DEFAULT_MAX_ITER = 1000;
const DEFAULT_TOL_FUN = 1e-8;
const DEFAULT_TOL_X = 1e-8;

/** Nelder-Mead minimization. `start` is the initial point. */
export function nelderMead(
  f: (x: number[]) => number,
  start: number[],
  options: OptimizeOptions = {},
): OptimizeResult {
  const maxIter = options.maxIter ?? DEFAULT_MAX_ITER;
  const tolFun = options.tolFun ?? DEFAULT_TOL_FUN;
  const tolX = options.tolX ?? DEFAULT_TOL_X;
  const n = start.length;

  // Build initial simplex: start point plus a step along each axis.
  const simplex: number[][] = [start.slice()];
  for (let i = 0; i < n; i++) {
    const point = start.slice();
    point[i] = point[i] !== 0 ? point[i] * 1.05 + 0.05 : 0.5;
    simplex.push(point);
  }
  const fval = simplex.map(p => f(p));

  let iterations = 0;
  let converged = false;

  const sort = () => {
    const order = simplex
      .map((_, i) => i)
      .sort((a, b) => fval[a] - fval[b]);
    const sortedSimplex = order.map(i => simplex[i]);
    const sortedFval = order.map(i => fval[i]);
    for (let i = 0; i <= n; i++) { simplex[i] = sortedSimplex[i]; fval[i] = sortedFval[i]; }
  };
  sort();

  const reflect = 1, expand = 2, contract = 0.5, shrink = 0.5;

  while (iterations < maxIter) {
    iterations++;
    // Best = simplex[0], worst = simplex[n].
    const best = simplex[0].slice();
    const worst = simplex[n];
    // Centroid of all but worst.
    const centroid = Array(n).fill(0);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) centroid[j] += simplex[i][j];
    for (let j = 0; j < n; j++) centroid[j] /= n;

    // Reflection.
    const xr = centroid.map((c, j) => c + reflect * (c - worst[j]));
    const fr = f(xr);
    if (fr < fval[0]) {
      // Expansion.
      const xe = centroid.map((c, j) => c + expand * (c - worst[j]));
      const fe = f(xe);
      if (fe < fr) { simplex[n] = xe; fval[n] = fe; }
      else { simplex[n] = xr; fval[n] = fr; }
    } else if (fr < fval[n - 1]) {
      simplex[n] = xr; fval[n] = fr;
    } else {
      // Contraction.
      let xc: number[], fc: number;
      if (fr < fval[n]) {
        xc = centroid.map((c, j) => c + contract * (c - worst[j]));
        fc = f(xc);
        if (fc <= fr) { simplex[n] = xc; fval[n] = fc; }
        else { shrinkSimplex(best); }
      } else {
        xc = centroid.map((c, j) => c - contract * (c - worst[j]));
        fc = f(xc);
        if (fc < fval[n]) { simplex[n] = xc; fval[n] = fc; }
        else { shrinkSimplex(best); }
      }
    }
    sort();

    // Convergence check: spread of function values and simplex size.
    const fSpread = Math.abs(fval[n] - fval[0]);
    let xSpread = 0;
    for (let j = 0; j < n; j++) xSpread = Math.max(xSpread, Math.abs(simplex[n][j] - simplex[0][j]));
    if (fSpread < tolFun && xSpread < tolX) { converged = true; break; }
  }

  return {
    x: simplex[0].slice(),
    fval: fval[0],
    iterations,
    converged,
    message: converged ? 'Converged.' : `Reached max iterations (${maxIter}).`,
  };

  function shrinkSimplex(bestPoint: number[]) {
    for (let i = 1; i <= n; i++) {
      for (let j = 0; j < n; j++) {
        simplex[i][j] = bestPoint[j] + shrink * (simplex[i][j] - bestPoint[j]);
      }
      fval[i] = f(simplex[i]);
    }
  }
}
