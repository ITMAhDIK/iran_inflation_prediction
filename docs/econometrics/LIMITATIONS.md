# Limitations

## General
- The existing Quantity Theory of Money calculator is preserved unchanged and independent of the econometric engine.
- No real Iranian historical dataset ships with the application; validation uses synthetic data with known parameters. Empirical validation of Iran-specific results requires a user-imported dataset.
- CSV import supports a date column followed by numeric columns, but does not yet provide semantic column-role mapping or persistent storage.
- GitHub Pages is static hosting; computation runs client-side. No Python backend or persistent server is used.

## Markov-Switching
- Implemented as MS-ARX (Hamilton filter MLE, Nelder-Mead optimization). MS-VAR is not included.
- Regime identification depends on sample size and separation between regimes; weak regimes may be degenerate.
- The current UI estimates and forecasts a two-regime MS-AR(1) without exogenous regressors; the engine supports MS-ARX inputs.
- Forecasts propagate filtered regime probabilities through the transition matrix and use a recursive probability-weighted conditional mean. This is a mixture approximation, not exact integration over all regime paths; predictive intervals are withheld. Regimes with non-stationary AR(1) coefficients are rejected for recursive forecasting.
- The UI withholds estimates when the optimizer has not converged; an identified finite likelihood alone is not treated as a successful fit.
- Transition matrix uses logistic-transformed diagonal probabilities (rows sum to one); for more than two regimes, off-diagonal mass is distributed evenly.

## NARDL
- Estimated by OLS on the asymmetric ECM. The current UI and forecast adapter use p=1, q=1 with a deterministic intercept; users cannot yet select lag orders or deterministic terms.
- NARDL forecasts use the fitted ECM recursion and observed lag buffers. The default p=1 recursion is checked with the second-order Jury stability conditions. Unless a future x path is supplied programmatically, x is held at its last observed level.
- Cointegrated levels regressors can be near-collinear; exact Pesaran bounds critical values are not implemented, so bounds-test inference is unavailable rather than reported as a calibrated result.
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
- The generic rolling-origin evaluator passes only data up to each origin to the forecast callback; callbacks must not access future observations through external closures or preprocessing.
- Model-specific point-forecast adapters for the current MS-AR(1) and NARDL(p=1,q=1, intercept) specifications are connected to the user-facing forecast/evaluation view.
- Rolling-origin evaluation re-estimates each model using only data through each origin. Forecasts are scored at the matching horizon (h-th forecast against h-step actual); evaluation origins are restricted to leave the full 12-step target window available.
- MS rolling estimation can be computationally expensive and may skip origins where the optimizer does not converge; the reported count is the number of successful out-of-sample forecasts, not the number of attempted origins.
- Point forecasts do not yet include propagated parameter/innovation uncertainty. Predictive intervals, CRPS, model-specific residual diagnostics, and real-data benchmark comparisons remain outstanding.
- Rolling directional accuracy is measured relative to each forecast origin; MASE is scaled from that origin's training sample.
- Probabilistic metrics (CRPS) are not implemented; reported as null. Predictive intervals are not emitted by the current adapters, so interval coverage/width remain null.

## Risk
- The Risk view can estimate filtered Markov probabilities and NARDL pass-through from user-selected monthly series. The selected dependent series must be an inflation-rate series, not a CPI level; the app cannot infer that semantic distinction automatically.
- Latest monthly inflation, volatility, persistence and forecast medians remain optional manual inputs; they are not yet populated from a unified forecast result.
- Composite risk scores are explicitly heuristics, not statistically calibrated probabilities.
- The Cagan 50% monthly threshold is a historical reference, not a formal hyperinflation test.

## Output modes
- Percentage mode uses the reference baseline; for time-series data an explicit comparison basis (MoM/QoQ/YoY/user base) must be selected and is applied consistently within a view.
