# Tibber Household Lab

A local dashboard for exploring your own Tibber electricity history: when you use energy, how consumption timing affects cost, and how an hourly price scenario compares with a monthly average.

**Public code. Private household history.** The application runs on your computer, at `127.0.0.1`. There is no hosted dashboard or shared backend. Bring your own Tibber API token; no account data is included in this repository.

Related research: [Germany Power & Renewables](https://github.com/anastasia-klein/germany-power-renewables), which examines the public German electricity market using SMARD, Microsoft Fabric and Power BI.

## Run locally

Requires **Python 3.11 or newer** and a browser. Download this repository as a ZIP and extract it, or clone it:

```sh
git clone https://github.com/anastasia-klein/tibber-household-lab.git
cd tibber-household-lab
python3 -m venv .venv
source .venv/bin/activate
python -m pip install .
python -m tibber_local
```

On Windows, use `py -3.11 -m venv .venv` followed by `.venv\Scripts\activate` instead of the two environment commands above. Then run the same installation and launch commands. The package installs timezone data on Windows.

The browser opens at **http://127.0.0.1:8767**. In **Connection**, enter your [personal Tibber token](https://developer.tibber.com/settings/access-token), choose a home and a historical start date. The initial download runs in the background; saved history remains available without an internet connection. Leave the terminal running while using the dashboard; press Ctrl+C to stop it.

Try synthetic data first, with no account or API calls:

```sh
python -m tibber_local --demo
```

Demo history is isolated from real history. Restart without `--demo` to connect your account. If port 8767 is already in use, add `--port 8768`.

An environment variable `TIBBER_API_TOKEN` or an ignored checkout-local `.env` file can also supply the token; see [.env.example](.env.example). Do not put a real key in a command-line argument, commit, issue or screenshot. After changing source code, rerun `python -m pip install .`, or use `python -m pip install -e .` for development.

## Explore and update

- **History & cost:** monthly consumption, API-recorded variable costs, hourly and monthly-average scenarios, daily consumption and optional known monthly rates.
- **Daily patterns:** mean hourly consumption and prices for weekdays versus weekends, a month/hour heatmap and the largest observed hourly loads.
- **Data & methods:** history coverage, missing intervals, calculation definitions and refresh settings.

Year, month and weekday/weekend filters apply across pages. Calendar grouping uses the home's timezone; UTC identifies intervals, preserving both repeated autumn hours. Missing observations remain missing, not zero.

Use **Refresh history** for an incremental update. This rechecks the latest 45 days for revisions and loads through yesterday. Choose **Recheck all history** for older gaps or corrections. Automatic refresh can run every 6, 12, 24 or 168 hours **while the application is running**; the default is manual. Years are discovered from saved data, so new years appear as history grows.

For an external OS scheduler, the same local environment can run:

```sh
python -m tibber_local --refresh
python -m tibber_local --refresh --full
```

No scheduler or background service is installed automatically. Failed refreshes retain the previous saved history; consumption and prices are committed together after validation. Multi-home accounts choose one home per data directory; changing homes requires a separate directory.

## What the scenarios mean

For hour `h`, consumption is `q_h` in kWh and the subscription price is `p_h` in currency units per kWh:

- **Recorded API cost:** sum of `consumption.cost`. Tibber defines this as consumption × applied unit price, including VAT where applicable, excluding fees where applicable, production reward and Grid Rewards. It is not a complete electricity bill.
- **Hourly scenario:** `sum(q_h * p_h)`, using `currentSubscription.priceInfoRange.total` at hourly resolution. Historical prices relate to the current/latest subscription; they are not proof of historic contract terms or a guaranteed quote for another tariff.
- **Monthly-average scenario:** for each local calendar month, multiply your selected consumption by the arithmetic mean of **all** hourly subscription prices in that month. Sum the monthly results. A complete price month is required; an unfinished current month is omitted from this comparison. Applying a weekday filter does not change the month's reference rate.
- **Hourly minus monthly average:** positive means the hypothetical monthly-average scenario costs less, negative means hourly costs less. Both totals and the difference use identical comparable hours. Other recorded costs may cover a larger period.
- **Known monthly rate:** optionally enter a bill/contract rate for a month, on the same tax and variable-charge basis. This separate comparator is not inferred from the API and does not include fixed fees.

Tibber Germany states that monthly dynamic billing uses an **SLP-weighted market average**, not an equal-hour average. The app's arithmetic monthly average is an **unweighted research benchmark, not the billed SLP tariff**. Its differences must not be presented as actual tariff savings. Use bill-verified monthly rates or obtain the applicable SLP series and reconcile charges before making that comparison. See [the verified billing method and required evidence](docs/monthly_tariff.md). Changing API prices alone does not prove how a contract is billed.

This release requests **hourly consumption and hourly aggregated prices**, including in years when the market uses quarter-hourly prices. It cannot reconstruct exact quarter-hourly settlement or simulate quarter-hourly device control. Unsupported sub-hourly inputs are rejected rather than silently misaligned.

Hourly profiles are descriptive. They do not identify appliances, confirm whether readings are measured or estimated, or establish how much energy can actually be shifted. Feasible load-shifting scenarios are deferred until household constraints and metering provenance are understood.

Field definitions and pagination limits: [official Tibber GraphQL reference](https://developer.tibber.com/api/reference.md). Read-only queries are used; this app never changes your Tibber tariff or device settings.

## Where private files live

Runtime history, known rates and configuration stay outside the source checkout:

| Platform | Default directory |
| --- | --- |
| macOS | `~/Library/Application Support/Tibber Household Lab` |
| Linux | `${XDG_DATA_HOME:-~/.local/share}/tibber-household-lab` |
| Windows | `%LOCALAPPDATA%\TibberHouseholdLab` |

`history.sqlite3` stores fetched intervals and rates; `config.json` stores the chosen home and update settings; `token` stores the locally entered credential. Environment/`.env` tokens take precedence over the saved token. Set `TIBBER_LOCAL_DATA_DIR` to choose another private directory **outside your Git checkout**. Back up that directory privately to move your history to another computer; using only the public repository and your own token is sufficient for a fresh download.

The token file is not encrypted by this application. POSIX file permissions restrict local access; Windows users should keep the directory in their own protected user profile. The server accepts loopback connections only, checks Host and write origins, requires a session for data access, serves only allowlisted assets and sends no telemetry. No external fonts, chart libraries or analytics are loaded. This is a single-user local application, not a hardened multi-user server; do not expose its port publicly.

The ignore rules exclude credentials and common data formats. These rules do not replace reviewing files before a public commit. Never upload your runtime directory, real-data screenshots, bills or debug exports to this repository or GitHub Actions. CI uses synthetic data only.

## Development checks

```sh
python -m unittest discover -s tests -v
node --check tibber_local/static/app.js
```

Tests cover consumption weighting, negative prices, DST, incomplete months, missing values, pagination, separate tariff rates, session access, cross-origin requests and DNS-rebinding Host checks. GitHub Actions also checks installation on macOS, Linux and Windows. The UI uses HTML, CSS, JavaScript and SVG; the backend uses Python's standard library and SQLite.

## Audit consumption provenance

```sh
python -m tibber_local.provenance
```

This optional local diagnostic writes `provenance_audit.json` to the private runtime directory. It compares daily shapes after fitting a single scale: a day is flagged as profile-like only when at least three other dates match below 0.5% relative RMSE. It also checks a possible mixed transition day, reports long zero runs, and preserves DST intervals separately from 24-hour shape fitting. Pairwise comparison can take longer as history grows.

These are statistical indicators, not supplier quality flags. An irregular curve is not certified as measured; a repeated curve does not establish the official SLP identifier, cause, or billing-method activation date. No period is automatically marked certified measured. Keep the resulting audit private alongside household history. See [the billing method and evidence requirements](docs/monthly_tariff.md).

For a monthly comparison with explicit SLP weights rather than the unweighted benchmark, see [the optional H0 reconstruction](docs/monthly_tariff.md#reconstruct-an-explicit-h0-counterfactual). It keeps reconstructed estimates separate from bill-verified rates and writes results only to local private storage.

The [same-day peak-shifting diagnostic](docs/peak_shifting.md) estimates a constrained aggregate potential while preserving every day's consumption. It supports night-hour restrictions and delay-only scheduling, but remains separate from a realistic whole-appliance-cycle model.

For a private monthly and clock-hour research summary, run `python -m tibber_local.patterns --start YYYY-MM-DD --end YYYY-MM-DD`. The end date is exclusive. Add `--shifting-json /private/path/peak_shifting.json` to reconcile a saved shifting scenario by month. The output distinguishes mean hourly consumption, each day's maximum-hour frequency and a period-wide high-load threshold; normalizes monthly levels per covered day; and reports observed weekday/weekend and seasonal groups. Tied daily maxima split one vote, and physical DST observations keep their UTC identities. Choose a measured-like research period explicitly rather than mixing in later calculated allocation profiles. Results stay in `consumption_patterns.json` in private runtime storage.

For private hourly distribution charts, install `python -m pip install -e '.[plots]'` and run `python -m tibber_local.boxplots --start YYYY-MM-DD --end YYYY-MM-DD`. The end date is exclusive. The PNG contains paired weekday and weekend boxes for each clock hour on one shared axis, quartile boxes, medians, mean diamonds and all observations beyond 1.5 IQR whiskers. Weekends mean Saturday and Sunday; public holidays are not reclassified. Each local clock-hour bucket retains separate physical DST intervals. The image defaults to private runtime storage; use `--output-dir` only for a private directory outside Git.

## Evening shifting scenarios

The local **Shifting scenarios** page follows the year, month and day filters. Choose a trusted consumption cutoff, a source window (20:00–21:00 or 18:00–23:00) and a movable share. The share applies to positive hourly excess above the same day's median consumption in 10:00–18:00, not to all evening consumption. The app does not identify cooking.

Compare a fixed 13:00–15:00 timer, the cheapest consecutive two-hour window inside 11:00–17:00, and preparation on the immediately preceding Saturday/Sunday for weekday source dates (same-day daytime for weekend source dates). Month filters select source dates; targets can lie in the preceding month. Only complete physical local days with both consumption and quotes are eligible. Missing target dates remain unshifted, and shifts are accepted only when cheaper. The application preserves UTC identities through DST.

Savings use subscription-specific hourly quotes with unchanged energy and fixed fees. They exclude additional reheating/storage energy, batch-cooking efficiency, power limits and schedule constraints. Previous-weekend preparation assumes knowledge of later weekday prices and is a hindsight bound, not a practical guaranteed saving. Results and trusted date limits remain local; no household output is published.
