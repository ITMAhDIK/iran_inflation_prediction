# Limitations

## General
- The existing Quantity Theory of Money calculator is preserved unchanged and independent of the econometric engine.
- No real Iranian historical dataset ships with the application; validation uses synthetic data with known parameters. Empirical validation of Iran-specific forecasts requires a user-imported dataset.
- GitHub Pages is static hosting; all computation runs client-side in the browser (TypeScript/Web Workers). No Python backend or persistent server is used.

## Markov-Switching
- Implemented as MS-ARX (Hamilton filter MLE, Nelder-Mead optimization). MS-VAR is not included.
- Regime identification depends on sample size and separation between regimes; weak regimes may be degenerate.
- The UI withholds estimates when the optimizer has not converged; an identified finite likelihood alone is not treated as a successful fit.
- Transition matrix uses logistic-transformed diagonal probabilities (rows sum to one).

## NARDL
- Estimated by OLS on the asymmetric ECM. Cointegrated levels regressors can be near-collinear; bounds-test inference is indicative and blocked for I(2) variables.
- Long-run multipliers are reported only when the error-correction coefficient satisfies the stability condition (rho < 0).
- Dynamic multipliers are conditional deviations from the no-shock baseline; deterministic intercept effects cancel and lagged input shocks are indexed explicitly.
- Scenario propagation requires the exchange-rate regressor scale (log or level with a baseline); unsupported shocks are rejected rather than silently ignored.

## TVP-VAR-SV
- Equation-by-element implementation with diagonal stochastic volatility (cross-equation error covariances are not modelled).
- FFBS draws use the full within-equation state covariance; log-volatility single-move conditionals use the stationary AR(1) initial-state prior.
- Log-volatility persistence (phi) is held fixed during estimation.
- Coefficient credible intervals use empirical posterior quantiles.
- Multi-chain convergence diagnostics (R-hat/ESS) are not implemented. The engine therefore marks posterior draws as exploratory and the UI withholds them as certified estimates.
- Recursive conditional-mean forecasts are implemented, but forecast intervals are approximate: they condition on posterior-mean coefficients/current volatility and omit future coefficient-state evolution and cross-equation shock covariance.
- Log predictive likelihood is not computed; it is returned as unavailable (NaN).

## Forecasting / evaluation
- Rolling-origin evaluation is leakage-free by construction (only data up to each origin is used).
- Probabilistic metrics (CRPS) are not implemented; reported as null.

## Risk
- Composite risk scores are explicitly heuristics, not statistically calibrated probabilities.
- The Cagan 50% monthly threshold is a historical reference, not a formal hyperinflation test.

## Output modes
- Percentage mode uses the reference baseline; for time-series data an explicit comparison basis (MoM/QoQ/YoY/user base) must be selected and is applied consistently within a view.
