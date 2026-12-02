# Empirical validation protocol — Iran monthly inflation

## Status

The rolling-origin engine now compares the selected econometric model with four univariate benchmarks:
- Naive: repeat the last observed monthly inflation rate.
- Drift: extrapolate the mean change observed in the training window.
- Historical mean: repeat the training-window mean.
- AR(1): recursively forecast an intercept-plus-AR(1) model re-estimated at each origin.

The benchmark code is covered by synthetic unit tests, including a no-lookahead test. **No empirical score for Iran is reported in this repository yet.** The repository currently contains no pinned, audited CPI input file, and the published test results are software tests rather than empirical forecast validation.

## Target definition

The primary univariate target is monthly CPI inflation in percent:
`pi_t = 100 * (CPI_t / CPI_(t-1) - 1)`.

Do not train the inflation-rate forecast on the CPI index level by accident. If a log-difference target is used instead, record that choice and convert forecasts back consistently before comparing with percentage-rate benchmarks.

## Candidate public CPI source (not yet vendored)

A candidate monthly series is the Statistical Centre of Iran (SCI) national CPI republished by Farmaanaa:
- Dataset: https://huggingface.co/datasets/Farmaanaa/iran_cpi_and_inflation_multisource
- File/config: `cpi.parquet`, `mart` config; retain only `source_id=sci` and `freq=M`.
- Dataset card reports monthly coverage 1390-01 through 1405-03, 183 observations, national level, base year 1400, vintage 1405-03, and CC-BY-4.0.
- The card identifies SCI (amar.org.ir) as the underlying official source. The repository has not yet independently checked the full downloaded file against the original SCI publication, so this is a candidate input, not a validated/pinned data release.

Never splice annual CBI observations into the monthly SCI series or splice CPI index levels across different base years without a documented overlap/rebasing method. Do not mix monthly SCI with annual CBI to increase sample size.

## Evaluation design

- Expanding-window rolling origin; all transformations, model fitting, and scaling are recomputed using only observations available at each origin.
- Horizons: 1, 3, 6, and 12 months.
- Keep a final 12-month target window untouched by training.
- Current UI uses up to the latest 36 eligible forecast origins (origin indices `max(30, T-48)` through `T-13`, inclusive) where sample size permits; report the number of successful origins per model and horizon. Failed/non-converged fits are skipped and must not be hidden.
- Report MAE, RMSE, MASE, sMAPE, and directional accuracy. MASE is scaled by the naive in-sample error at each origin.
- Compare each model against all four benchmarks on exactly the same origin dates. If a model fails at an origin, disclose the smaller effective sample rather than comparing silently on different samples.
- Do not use future observed exogenous values for NARDL. A NARDL backtest must state whether the future exogenous path is a real-time forecast, a separately specified scenario, or a constant-last-value assumption. These designs answer different questions and must not be mixed in one ranking.

## NARDL data requirement

NARDL requires a second, economically justified, monthly regressor aligned by date with the inflation target. CPI-only input is insufficient. Record its source, units, transformation (level/log), release timing, and availability at each forecast origin. Do not select an arbitrary variable merely to make the model run.

## Required audit before empirical claims

1. Pin the exact dataset revision and SHA-256; preserve the original source file and its license/attribution.
2. Check duplicate/missing months, date ordering, numeric units, CPI positivity, and consistency of published MoM values with recomputed CPI changes.
3. Compare selected observations and the latest vintage with original SCI publications.
4. Save the exact target series and transformation metadata used by each run.
5. Produce per-origin forecasts and actuals, not only aggregate metrics, so results can be independently reproduced.
6. Compare model and benchmark metrics on a common origin set and report confidence intervals or a suitable paired forecast comparison before declaring a winner.

## Current limitations

- Predictive intervals, parameter uncertainty propagation, CRPS, and formal paired forecast comparison are not implemented.
- Markov rolling estimates may fail to converge at some origins; successful origin counts are essential.
- NARDL results depend on the exogenous path assumption and cannot be interpreted as unconditional inflation forecasts unless that path is itself forecast.
- Synthetic tests validate code paths only; they do not establish economic validity or predictive skill for Iran.
