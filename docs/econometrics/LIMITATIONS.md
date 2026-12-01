# Limitations

## General
- The existing Quantity Theory of Money calculator is preserved unchanged and independent of the econometric engine.
- No real Iranian historical dataset ships with the application; validation uses synthetic data with known parameters. Empirical validation of Iran-specific forecasts requires a user-imported dataset.
- GitHub Pages is static hosting; all computation runs client-side in the browser (TypeScript/Web Workers). No Python backend or persistent server is used.

## Markov-Switching
- Implemented as MS-ARX (Hamilton filter MLE, Nelder-Mead optimization). MS-VAR is not included.
- Regime identification depends on sample size and separation between regimes; weak regimes may be degenerate.
- Transition matrix uses logistic-transformed diagonal probabilities (rows sum to one).

## NARDL
- Estimated by OLS on the asymmetric ECM. Cointegrated levels regressors can be near-collinear; bounds-test inference is indicative and blocked for I(2) variables.
- Long-run multipliers are reported only when the error-correction coefficient satisfies the stability condition (rho < 0).
- Dynamic multipliers are a first-order simulation approximation.

## TVP-VAR-SV
- Equation-by-element implementation with diagonal stochastic volatility (cross-equation error covariances are not modelled).
- Log-volatility persistence (phi) is held fixed during estimation.
- Posterior aggregation uses a normal approximation for credible intervals; the log predictive likelihood is not computed.
- MCMC convergence depends on chain length/burn-in; small samples yield imprecise estimates.
- Forecasting is a placeholder (intercept-only propagation) and should be treated as illustrative.

## Forecasting / evaluation
- Rolling-origin evaluation is leakage-free by construction (only data up to each origin is used).
- Probabilistic metrics (CRPS) are not implemented; reported as null.

## Risk
- Composite risk scores are explicitly heuristics, not statistically calibrated probabilities.
- The Cagan 50% monthly threshold is a historical reference, not a formal hyperinflation test.

## Output modes
- Percentage mode uses the reference baseline; for time-series data an explicit comparison basis (MoM/QoQ/YoY/user base) must be selected and is applied consistently within a view.
