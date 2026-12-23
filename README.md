# SWIMLAB

Local-first Garmin swimming analytics. The main dashboard is in English; the
Oceanman 14K preparation tab is in Spanish. Node.js **22.16+**.
No framework, chart CDN or external analytics. Uses the official Garmin FIT SDK,
fflate for Garmin's ZIP exports, and Node's built-in SQLite.

```powershell
Set-Location 'C:\path\to\SwimLab'
npm ci
npm start
```

Open <http://127.0.0.1:8787>. Put the **Garmin Personal API** key alone on one
line in `.garmin-api-key` in the project root. The file is ignored by Git and
read on each sync; a key previously saved in this browser still takes precedence.
The single **Sincronizar** button updates swimming and FIT first, then up to
365 days of Health and the weight sheet. Progress and errors are shown below the
header. Keep the Swim page open until all sources finish; reloading reconnects
to a running swim import, but the Health phase must be retried if interrupted.
Stop the server with Ctrl+C. Tests: `npm test`.
SQLite is experimental in Node 22 and may print a warning.
`npm start` runs Node with `--use-system-ca`, so it trusts your OS certificate
store. This is required on networks with a TLS-intercepting proxy (common on
corporate laptops): without it, outbound HTTPS requests the OS already trusts
(such as the published Google Sheet used for weight) fail with a generic
"fetch failed" / certificate error. If you start the server another way, pass
the same flag or set `NODE_OPTIONS=--use-system-ca`.

## Health

Use the **Health** link to open a separate dashboard; **Swim** returns to the
original view. Both use the saved local `.garmin-api-key` or a key previously
saved **unencrypted** in browser localStorage. In cloud deployments both use the
server's `GARMIN_API_KEY`. The Swim header is the single place to sync both.

Health retrieves Garmin data on demand in blocks of at most 28 days and keeps
those blocks, detailed nights and weight readings in the same local SQLite or
cloud PostgreSQL installation as Swim. Later page loads first use the saved
data and only fetch missing or stale blocks. Large periods still trigger many
Garmin requests; authentication errors and rate limits stop the download and
saved data remains visible. Missing metrics are not replaced with zero.
Diagnostic JSON and sleep details contain sensitive personal information.
The account identifier is fingerprinted and, like Swim, prevents mixing another
Garmin account into the same database. **Cloud access has the same access controls as Swim: this app has
no user authentication. Anyone who can reach the deployment can request health
data using the server key. Protect the entire deployment externally or keep it
private.** The local server remains loopback-only.

Weight is imported from the published Google Sheet, using the `Dia` and `Pes`
columns. The default public URL can be replaced with
`HEALTH_WEIGHT_SHEET_URL`; use a published CSV URL. The import accepts Spanish
day/month/year dates and decimal comma. Garmin weight values are retained as a
fallback but sheet values take precedence. Detailed nights combine the Garmin
sleep window with intraday heart-rate samples from the same and previous day;
the displayed sleeping minimum excludes all samples outside that window.

The comparison uses available readings from the last 7 calendar days versus the
preceding 28, showing sample counts. The normal band is that preceding baseline's
mean ± one population standard deviation and requires 14 readings. The optional
form index is an illustrative, non-medical indicator, not Garmin's readiness:
HRV, sleep score, resting heart rate, stress and Body Battery have equal weights.
Each component
starts at 50 and changes by 2.5 points per 1% improvement or worsening against the
baseline, clipped to 0–100; lower heart rate and stress count as improvements.
It requires at least 3 recent readings and 14 baseline readings per component, and
at least 3 of 5 components overall; coverage is shown. These thresholds and weights
are heuristic, not validated or suitable for diagnosis or treatment decisions.

HRV's displayed normal band is the latest 28-day personal mean ± one population
standard deviation and needs 14 readings. It is descriptive of this account, not
a universal or clinical range. Sleep plots use bars with a 7-day moving mean;
VO₂ max uses a 28-day moving mean to make sparse measurements legible.

## Dashboard

SwimLab opens directly on the swim dashboard.
Sessions with a recorded distance below 500 m are hidden throughout the app,
including records and Oceanman, without deleting stored activities. Sessions
with an unknown distance remain available for data-quality review.

- The **Today** command center opens with the Oceanman readiness index, race countdown,
  current-week plan progress, 7-day load, acute:chronic load, recent open-water pace
  versus the 6-hour cutoff, and a stacked pool/open-water chart of the last four weeks.
- **Cómo subir tu índice** (Inicio and Objetivo) ranks the readiness checks by the
  points still available and shows the top three actions as urgent, important or
  improvement items, using the last open-water and long sessions, sessions per week,
  average session distance and DPS/pace fade.
- **Lago d'Orta** projects the 14 km race from the recent open-water sessions (or pool
  sessions with a +4% pace penalty): each session is scaled with a Riegel-style
  exponent (1.03 optimistic, 1.06 central, 1.10 cautious), then adjusted for conditions
  (+0/2/5%) and wetsuit (−3%). Feeding stops, carbohydrate and fluid totals, km-by-km
  splits against a proportional 6 h cutoff line, margin, a day timeline and the open-water
  training ladder are calculated from those estimates. All options are editable and kept in
  the browser; official feed points and cutoffs must be confirmed with the organisation.
- **Récords → Comparar esfuerzos** compares any two efforts of 200 m or more (for example your 500 m
  record with the 800 m one, or your two best 1000 m). It scores every comparable metric
  (pace, splits, fade, DPS, strokes per 100 m, swim index, rest, consistency…) with green for the
  winner and red for the loser, adds a radar profile and length-by-length pace/DPS/strokes charts.
  A combined chart plots elapsed time against distance (including recorded rests and gaps)
  over per-length active pace bars on a separate scale; bar tooltips also show each length's
  duration. Small FIT overlaps do not make the line go backwards, but each length-end time
  is retained. The chart requires complete timed FIT lengths for each displayed effort;
  open-water efforts have no invented lengths. Each effort shows its pool length when known.
  Absolute values (time, strokes, lengths) are ranked only when both distances match.
  Pool-length dependent metrics (SPL, SWOLF, TPL) are ranked only between the same pool length.
- **Objetivo → Diagnóstico** reviews weekly and monthly load, acute:chronic ratio, weekly ramp,
  rest days, training streak, an overload-risk estimate (volume based, not medical), DPS, SPM,
  tempo regularity, SWOLF, in-set fatigue, moving ratio, stroke mix, open-water share and
  variety, each with a status and a reference.
- **Evolución** opens with "what changed" (last 4/8/12 weeks versus the previous period,
  coloured by whether the change is good) and four chapters — pace, technique, volume and
  relations — each with a one-sentence takeaway.
- **Récords** explains every record: what changed against the record it beat (DPS, cadence,
  rest, pace), how it compares with the usual effort, even/negative split, session context,
  training volume beforehand, and a timeline of how the record has fallen.
- The main tabs are Inicio, Evolución, Actividades, Récords and Objetivo; training
  patterns are linked from Evolución and routes from Actividades.
- Timeframe, environment and excluded-session controls are in the collapsible
  filter section above the dashboard. CSV export remains in the header.
  The global date and environment filters apply to the existing analytics; Oceanman
  uses all saved dates and swim types, while respecting the excluded-session toggle.
- **Contexto IA** downloads a Markdown prompt with the current global filter scope,
  data coverage, environment and stroke summaries, weekly trends, personal bests
  and their monthly history, Oceanman readiness, and every globally filtered logbook
  session. The logbook's own filters and the podium size do not restrict this report;
  Oceanman still uses full saved history. GPS coordinates and sensor time series are
  omitted. Nothing is sent to an AI service: review the personal and health data
  before choosing whether to share the downloaded file.
- Moving pace vs distance scatterplot; pace and distance histograms.
- Evolución opens with a weekly chart with metric and period selectors. Distance and
  session totals are stacked by pool and open water; other metrics retain separate
  environment selection. Global filters still apply. The pace/distance scatter and
  personal-best pace by distance are visible alongside the weekly chart.
  Other analyses remain under **Más análisis y gráficas**, including distance/pace distributions,
  SWOLF, pace, swim index, DPS, HR and temperature trends, plus moving-time and
  moving-ratio distributions. Rolling means and point tooltips make trends easier
  to distinguish from individual-session noise.
- Performance includes a compact Pearson correlation matrix for distance, moving
  ratio, pace, heart rate, DPS, SWOLF and temperature. Symmetric duplicates are
  hidden; sample counts and the five strongest relationships remain available.
- Training patterns adds weekday/hour heatmaps and charts for weekday frequency,
  weekday volume, start-hour frequency, start-hour volume, monthly distance and
  sessions, environment mix, and pool-length volume.
- Session SWOLF trend and pool / open-water summaries, including counts, session
  share, distance, pace, moving time, heart rate and available technique averages,
  plus pool-length breakdowns. Pace is distance-weighted; other averages use
  measured sessions. Pool-length metrics are not applicable to open water.
- Training patterns includes a metrics-by-stroke table for freestyle,
  breaststroke, backstroke and butterfly, separated by pool length and following
  the dashboard filters. It shows session/length coverage, distance, active time,
  FIT timer, pace, strokes, SPM, tempo, SPL, DPS, TPL, LPM, SWOLF and swim index.
  Only lengths with valid distance and duration enter the totals; stroke-derived
  metrics require counts on every included length. Rates use totals rather than
  averages of individual length rates. Rests and unrecorded gaps do not enter
  active time. Session HR and temperature are not attributed to individual styles.
- Weekly trends for distance, pace, DPS, SPL, SWOLF, TPL, efficiency, SPM and tempo.
  Distance is a weekly total and includes empty weeks as zero. Other metrics
  average measured sessions in each week; their trailing four-week means skip
  missing weeks. Tempo and pace include pool and open-water sessions; other
  technique metrics use pool sessions only. Efficiency is the swim index
  (moving speed in m/s × DPS in m/stroke). Weeks start on Monday, and the mean
  can use earlier weeks outside the selected date range. Four weeks are required.
  The current week is incomplete and is labelled in chart tooltips.
- Monday-Sunday x 24-hour heatmap: counts **session starts** in Garmin's local
  start time, not the computer's conversion of GPS timestamps or hours swum.
- Pool / open-water, date-range and excluded-session filters affect the dashboard.
- Configurable top 3/5/10 personal-best selector for exact-length efforts by stroke: sprint
  (40/50/80/100 m), middle distance (200/400/500 m), and long distance
  (800/1000/1500/2000 m), plus 80/100/160/200/400 m individual medley. Results use
  the current filtered view and recorded pool lengths only. The category overview
  counts distances with a record and dates the most recent current category leader;
  it does not count historical records that have since been surpassed. Each distance
  retains its qualifying effort count, activity links and weekly/monthly progress.
  Distances without a qualifying record are hidden by default and can be shown
  with **Mostrar distancias sin marca**.
  Open-water records use whole activities within ±7% of 750/1000/1500/1852
  (nautical mile)/3000/5000 m, ranked by moving time. Actual distance and
  moving pace are shown; shorter activities within a range can rank faster.
  Each podium entry has a **Ver análisis** disclosure, including exact effort
  metrics. Technical patterns compare each current record with its previous
  available record, reporting median changes and metric-specific coverage for
  DPS, SPM, tempo and SPL (the latter only for matching pool lengths). SPM and
  tempo express the same frequency inversely; records from different distances
  can share a session. Pool effort halves use active lengths without rests; if
  halfway falls inside a length, time and strokes are split proportionally.
  Pool statistics
  identify the exact winning active-length range and use only that effort's
  lengths, never session technique averages. Effort elapsed time/pace include
  intervening rests and gaps; active time/pace and stroke metrics exclude them.
  Missing counts leave stroke-derived values unavailable without removing the
  timed record. Effort HR and temperature remain unavailable, not replaced by
  session summaries. Open-water stats use the whole qualifying activity and
  show its available HR/temperature; pool-length metrics do not apply.
- Overall stroke mix is weighted by recorded active pool-length distance in the
  filtered view. Drills, mixed and unknown lengths remain in the denominator,
  even though they are not displayed as a separate stroke. Sessions without
  recorded lengths and open-water sessions do not contribute; coverage is shown.
- Open-water GPS routes always open together on the online OpenStreetMap map,
  with zoom and pan. This tab uses all saved OW history regardless of the global
  date/environment filters, while respecting the excluded-session toggle.
  The map and FIT samples load when the tab opens, not on other dashboard tabs.
  Leaflet is served locally; only online tiles contact
  `tile.openstreetmap.org`, disclosing the visible area, IP and application origin
  (without the page path or query), not the GPS track or swim metrics. Not suitable
  for navigation.
- All saved open-water swims **over 500 m** are automatically loaded and initially
  enabled for comparison. Checkboxes toggle individual swims; enable/disable all
  or a selected year with the group controls. Changing visibility does not reload
  FIT samples or change a swim's color. Samples come from saved storage, not Garmin.
  Complete 250 m splits use FIT distance/time in moving min/100 m, excluding
  stationary intervals (no recorded distance advance). A pause inside an interval
  with distance advance cannot be separated exactly; this is sample-derived moving
  pace, not a redistribution of Garmin's whole-session moving-time summary.
  The scrollable charts label every 250 m, share one vertical scale per chart,
  show measured split markers and smooth only the visual connections without
  overshooting the endpoints. Each swim has one continuous visual line through
  its available points, including across missing splits; this does not create
  measured points or include those gaps in the numerical analysis.
  Boundary timestamps are linearly interpolated between adjacent recorded
  distance/time samples, never extrapolated from session averages or GPS geometry.
  There are no arbitrary 120 s / 250 m recording cutoffs. Missing samples,
  non-increasing timestamps and distance resets still invalidate numerical
  coverage; incomplete final splits are omitted.
  Degradation is `(pace / first-500-m pace - 1) × 100`, available only with
  complete 0–250 and 250–500 m splits in one continuous recording. Disconnected
  splits cannot form a baseline, 500 m block or consecutive change. A second chart and 500 m block tables
  compare degradation; summaries show mean pace, variability (population standard
  deviation / mean), mean absolute consecutive pace change, first post-500 m
  split slower than baseline, final/maximum degradation, accelerations and
  recoveries. A recovery is a faster split immediately after a slower consecutive
  split. These describe recorded performance, not physiological fatigue or a
  prediction of 14 km endurance. Missing coverage remains explicit. The compact
  summary emphasizes numeric metrics and total/evaluated distance, with a sticky
  date link and full activity name/ID on hover; block and acceleration details are
  expandable.
- Full metric logbook with sortable columns and distance / pool-length filters;
  FIT status, exclusion flags and review controls remain outside the table.
  The activity calendar offers week, month and year views with previous/next
  navigation. It follows the global and logbook filters, not table pagination.
  Daily distance and distance-weighted pace open a dialog listing each session
  with a link to its activity analysis. Period totals and per-session averages
  show the number of available distance and moving-time measurements; missing
  dates are omitted, and the pace combines environments if both are selected.
  The logbook also includes a filtered summary, text search, FIT-status and
  recent-session filters, pagination, a sticky date column and optimized mobile
  cards. Summary and CSV values use the complete filtered result, not only the
  visible page.
  These filters also apply to CSV export, but not the other dashboard views.
  Date links open activity detail; ID, activity name and weekday are omitted
  from the table. Toggle Session, Times, Stroke, Sensors and Stroke mix column
  groups; Sensors and Stroke mix start hidden. Optional conditional colors use
  green/yellow/red for favorable/middle/unfavorable values in three equal ranges
  between each filtered column's minimum and maximum. Targets can be reversed
  or disabled per metric. Selected defaults favor higher SPM, lower tempo and
  lower average temperature; higher stroke percentages mean more presence, not
  better technique. Counts and HR have no default target. Only average temperature
  is displayed in the table; source minimum/maximum values remain in full exports.
  SPM, tempo and temperature targets are not universal ideals. Missing and constant
  values remain uncolored. Compare similar workouts: colors are relative to the
  current filtered sessions, not absolute performance or health grades.
  Display settings last until page reload and do not remove columns from CSV
  or AI exports.
  Reversible per-session review and import warnings remain available.
- Oceanman tab with the supplied 35-week plan, weekday distance, swim-distance
  summaries, four rolling-volume targets, weighted readiness checks and daily /
  weekly / monthly readiness history. Each point shows the historical progress and
  weighted contribution of every check in a visual popup opened from each point;
  its date controls navigate between displayed historical points. A selector plots
  one check or the overall index. Missing check evidence is not plotted as zero.
  The index-period selector beside the current score also controls the historical
  calculation and the checks. The first screen prioritizes the next check,
  28-day score change, current weekly target, 28-day open-water share, load ratio
  and evaluable OW sessions. The full 35-week matrix and seasonal reference are
  collapsed until needed. It analyzes the full saved history and
  respects the global excluded-session toggle; plan weekly volumes are shown in km.
  Daily distance cells share a blue heat scale across all 35 weeks; zero and
  future values are uncolored. The cumulative-deficit column is no longer used.
- Oceanman is a training-evidence index, not medical advice, a validated
  physiological model or a probability of finishing. Weights: long session 10%,
  recent open-water endurance 12.5%, weekly volume 25%, monthly volume 25%, continuity 5%,
  consistency 5%, open-water specificity 12.5% and FIT technical stability 5%.
  The selected-window OW share prevents a large pool-only volume or a single long OW
  session from inflating race specificity. Missing evidence adds no points
  and its weight is not redistributed; the evaluable weight is shown separately.
  The Lago d'Orta June climate panel is a static reference supplied for planning,
  not live or official race-condition data.
- Demo data is explicitly synthetic and never written to SQLite.

The Oceanman race pace reference is the arithmetic cutoff pace for 14 km in
6 hours (2:34/100 m). A margin below that pace is descriptive session evidence,
not a race-time prediction or a substitute for navigation, conditions, nutrition
or uninterrupted endurance.

## Activity lab

Click an activity's date in the logbook, a podium date, or a point in
the pace/SWOLF charts or a route on the map to open its dedicated `#activity=<id>` page. Links can be
copied and reloaded; Back returns to the previous dashboard tab and its filters.
The detail page shows the selected activity even if it is excluded from analytics.
Its top-five personal bests use the current dashboard filters and rankings, not
the historical rankings at the time of the swim. An activity outside those
filters cannot be ranked in this view.

Four internal tabs keep the analysis readable:
- Overview: session totals, the ordered distances of detected sets, current top-five
  personal bests and stroke distance shares. Selecting a set opens its detailed view.
- Sets & lengths: a timeline of lengths and recorded rests, a set selector and
  a choice of pace or stroke-count chart. Active lengths stay in the same set until
  a recorded rest, even across stroke changes or timing anomalies; unrecorded gaps
  are identified without treating them as rest. A selected set shows its length tiles,
  DPS, SPM, tempo, mean SWOLF, stroke count, SPL, TPL, LPM, swim index, timing and
  sample-weighted heart rate. Stroke-derived set metrics require recorded counts for
  every length; missing values are not estimated. The tab also has pace/stroke charts and
  a detailed table including duration, timer, DPS, SPM, tempo, LPM, SWOLF and aligned HR.
  Charts can be filtered to a set, and the exact-length table can be grouped by
  set while retaining recorded rests.
- Technique & trends: session technique metrics, pace versus saved sessions of the
  same environment, configurable per-stroke/pool-length charts, first/last-quarter medians
  (minimum eight measured lengths), and descriptive Pearson correlations
  (minimum five varying pairs). The evolution chart includes a five-length rolling
  mean; a full length-metric correlation matrix
  highlights the strongest relationships. Shared metric formulas are not evidence
  of causation. The same set selector also filters these charts and statistics.
- HR & GPS: actual FIT HR samples, recording gaps, sample statistics, optional
  device temperature and open-water route, recorded speed/pace and distance.

FIT sensor records are saved separately in SQLite/PostgreSQL and fetched only for
the opened activity, not with every dashboard page. The next **Sync Garmin + FIT**
also enriches previously completed FIT caches once; an export with no timed records
is marked unavailable and is not repeatedly downloaded for missing HR.
Opening detail never contacts Garmin. Missing HR is explicitly reported: a session
average never becomes an invented temporal curve or personalized HR zones.

Length SWOLF is elapsed length seconds + recorded strokes; it may differ from the
Garmin summary. Length HR averages only samples in `[start, end)` and is not
time-weighted. Block boundaries come only from recorded rests; gaps and overlaps
do not prove a rest. Blocks are **inferred, not official Garmin laps**. Missing
distance or duration makes affected set totals and metrics unavailable.
Blank timeline intervals are unrecorded, not assumed to be rest. OW pace is
`100 / recorded speed` and remains susceptible to GPS noise. Synthetic sensor
samples are available only in the clearly labelled demo.

## Metric definitions

Distance is metres; all stored durations are seconds.
**Pace = 100 x moving time / distance**, not elapsed or timer time.
Overall pace is distance-weighted, using only sessions with both metrics.
Moving ratio = moving / elapsed; SPM = strokes / moving minutes;
SPL = strokes / active lengths; DPS = distance / strokes;
TPL = moving seconds / active lengths; LPM = active lengths / moving minutes.
Tempo = 60 / SPM in seconds per recorded stroke, unavailable when SPM is missing
or non-positive. Session SPM is calculated from session strokes and moving time;
length and set SPM use recorded strokes and elapsed length durations, excluding
rests. Set tempo uses the totals, not the mean of length tempos. Summary and
weekly tempo are means of available session tempos, not 60 / mean SPM.
SPM and tempo follow the device's stroke-count convention: no assumed doubling of
arm strokes. Tempo represents the time between entries of the same hand only if
the recorded count represents that cycle. The source-reported cadence is retained
in the database but is not substituted for missing calculated SPM.
In particular, LPM is *not* cadence or strokes per minute.

The list API's pool length is in centimetres; decoded FIT pool length is in metres.
FIT lengths supply distance-weighted freestyle, breaststroke, backstroke and butterfly
percentages. Drills, mixed and unknown strokes remain in the denominator, so known
styles are not inflated to 100%. Open-water percentages and pool-only metrics normally stay
unavailable. Temperature is the recorded session average when present, not an
invented mean of minimum and maximum. Missing values are `NULL` / `--`.

## Efforts, not invented records

These are locally calculated efforts, **not Garmin's official personal-record service**.
Exact-distance, consecutive active FIT lengths are used, with time from the first
length's start to the last length's end. **Intervening rests count.** There is no
interpolation, estimation from session pace, or conversion of yard efforts into exact
metre records. A stroke-specific effort requires at least 90% of its recorded
distance in that stroke; all other lengths, including drills and mixed/unknown
strokes, count toward the remaining distance. IM requires equal butterfly /
backstroke / breaststroke / freestyle legs, in that order. Overlapping timestamps
and implausible length times cannot qualify. Each session contributes at most one
best effort per category, so overlapping windows cannot fill a podium.
Each distance card also shows the number of valid, non-overlapping attempts in the
current filtered view.
Record cards can flag a pace as **Dudoso** when it is at least 25% faster than
the median of at least two other sessions at that distance, or over 35% faster
than an independent best over a distance 1.25–4 times longer. A current best is
**Mejorable** when it is over 15% slower than such a longer-distance reference.
These are heuristic warnings, not proof of errors; pool lengths, open-water
conditions and training can affect comparisons. Doubtful efforts can be excluded
and restored from the records page. Exclusions are per category and exact FIT
window (or open-water activity), stored in the browser, and never delete source
data. Another effort from the same session may then appear; attempt counts still
include excluded efforts. Demo exclusions remain in memory only.
The pace-by-distance chart uses the pace of the fastest-time effort in each
category, with equally spaced labels for all target distances, and is found in
Performance. Open a distance card's progress button to compare each week's or month's best time
with the cumulative best through that period, using all qualifying sessions in
the current filters, independently of the podium size. Weeks start on Monday;
periods without efforts have no point. The dashed trend smooths the mean of up
to the last three periods with efforts and connects gaps; at least two periods
are needed. Open-water pace uses the actual distance
of the fastest-time activity, which may not be the fastest-paced activity.
Fastest session uses moving pace and a minimum 100 m session distance.
Record cards highlight total effort time (including rests) and show pace per 100 m.
Whole-session records and rankings highlight elapsed time and show moving pace
separately when available. The ranking criteria are unchanged.
When lengths are unavailable, the dashboard says so instead of displaying a fake record.

## Oceanman readiness

Every check uses only the selected 28, 56, 90 or 180-day horizon (56 by default),
up to the evaluation time. Calendar days include today. The history chart recomputes
the current model at each saved session date and today, without later sessions;
it is not a record of past model versions.

- Long session: among recent pool/OW sessions >=1.5 km with valid timing and >=70%
  moving/total time, pick the highest score: distance / 5 km (capped at 100%),
  multiplied by freshness. Freshness is `1 - elapsed calendar days / window days`.
  This may include intervals and does not predict race time.
- OW endurance: average the distances of up to the three latest OW sessions >=2 km
  with valid timing and >=70% moving/total time. Divide by 10 km, cap at 100%, and
  multiply by the freshness of the latest eligible session using the same formula.
  The latest session's distance and age are shown. The 70% minimum permits rests;
  it does not prove uninterrupted swimming.
- Weekly and monthly volume: moving totals over 7 and 30 calendar days, with
  reference targets of 20 and 75 km. For a 28-day horizon the monthly check uses
  28 days and a proportionate target of 70 km. These are not prescriptions to
  increase load suddenly and may overlap in the index.
- Continuity: median moving/total time in at least three recent >=1.5 km pool/OW
  sessions with valid timing; 50% or less scores zero and 70% scores 100%.
- Consistency: count 7-day blocks ending today, requiring >=3 sessions in at least
  75% of the `floor(window / 7)` blocks.
- OW specificity: share of total distance in OW within the selected horizon.
  Progress reaches 100% at 35%; no OW is zero when other swim volume exists.
- Freestyle stability: from the latest five eligible pool sessions (at least three),
  use continuous freestyle series >=400 m. A recorded rest, change of stroke,
  invalid length, sequence gap, overlap over 0.5 s or timing gap over 15 s splits
  a series. Each length must have a plausible pace (30–900 s/100 m), the recorded
  pool length, valid timing and positive strokes. Compare the first and last
  quarters of each series, take the median change across series within each session,
  then the median across sessions. Pace slowdown and DPS loss must each be <=5%;
  the worse deterioration scores 100% at <=5% and zero at >=15%. DPS, SPL, LPM
  and SWOLF are supporting evidence, not additional scores. These are heuristics;
  intensity, warm-up, drills and turns affect the comparison.

These checks cannot measure fueling, navigation, cold tolerance, recovery or the
actual race conditions; volume windows are distance totals, not a clinical ATL model.

## Data quality

Suspect sessions are **excluded by default, never deleted**. Review reasons and
override with Automatic / Always include / Always exclude. An optional view toggle
includes all excluded sessions; it does not make invalid FIT lengths eligible for records.

Automatic flags:

- Missing/non-positive distance, moving/elapsed time; invalid local date.
- Moving time exceeds elapsed by more than two seconds.
- Distance over 100 km; pool length outside 10-100 m.
- Moving pace below 35 seconds/100 m, above 10 min/100 m in pools, or above
  20 min/100 m in open water.
- Pool distance vs active lengths x pool length differs by more than 2% (minimum 2 m).
- Within each environment, at least eight pace observations are required for a
  robust log-pace MAD score over 4.5, also requiring a multiplicative deviation
  greater than 1.5. Zero MAD does not trigger a statistical flag.

Legitimate drills can look unusual. Thresholds are review aids, not proof of bad data;
long distances alone are not removed as statistical outliers. Original swim metrics
remain in `activities.raw_metrics`; decisions survive resync.

## SQLite & privacy

Default location: `%LOCALAPPDATA%\GarminSwim\swim.sqlite`, **outside OneDrive**.
To choose a different database, before starting:

```powershell
$env:GARMIN_DB_PATH = 'C:\private\swim.sqlite'
npm start
```

`activities` has explicit source metric, stroke percentage, review and FIT status
columns. `lengths` stores recorded swimming lengths. `swim_metrics` is a queryable
SQL view adding pace, moving ratio, SPM, SPL, DPS, TPL and LPM.
Activity IDs are primary keys; history sync upserts without duplication.
Changed source measurements invalidate cached lengths for reimport.
Account fingerprints prevent accidental mixing of two people's databases.
History scans stop at 5,000 activities across all sports, with an explicit coverage
warning if capped. Existing saved activities are not deleted when absent from a scan.
Successful FIT imports are cached; failed imports retry next sync. HTTP 204/404
exports are marked unavailable. Rate limits or authentication errors stop the sync
explicitly; already saved work remains available. A stopped import resumes on next sync.
FIT requests are sequential with a 750 ms gap. This is not a guarantee against
Garmin quotas: respect any displayed `Retry-After` delay before syncing again.

Only allowlisted swim metrics, names, local start times, pool lengths and available
open-water GPS points are persisted in the database. No profile details, keys,
access tokens or downloaded FIT files are stored there. On the first sync after upgrading, saved open-water
activities are re-imported to check for route points; unavailable FIT exports remain
visible as import warnings.
If you use `.garmin-api-key`, your Personal API key is stored there unencrypted;
Git ignores it, but a forced `git add -f`, backups, or cloud folder synchronization
can still expose it. Restrict access to the file. The temporary Garmin access token
exists only in memory during sync. The **unencrypted database contains
personal health data and may contain precise GPS routes**: protect it and its
WAL/SHM sidecars and backups.
CSV exports also contain personal data; choose a safe download location.
The app is single-user, loopback-only, with same-origin write checks and no CORS.
It is not designed for hosting, shared computers or public network exposure.
Revoke any API key you have shared in a chat.

## Integration

The server exchanges `Authorization: ApiKey ...` at
`POST /personalapitoken-service/personal-api/personal-api-key/token`, using
`Accept: */*` because the real endpoint returns a `text/plain` token and rejects
JSON-only negotiation. Activity lists use
`GET /activitylist-service/activities/search/activities?start=0&limit=100`.
FIT exports use `GET /download-service/files/activity/{activityId}`, decoded only
after integrity validation. ZIP contents are never written to disk.
All requests go directly to `https://personal.connectapi.garmin.com`.

Program reference: <https://developer.garmin.com/gc-developer-program/overview/>.
Endpoint paths were provided from the user's Personal API documentation.
