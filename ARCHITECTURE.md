# Architecture

## System boundaries

The monorepo contains three logical layers. `frontend` is a Next.js App Router application and
owns navigation, accessible controls, display formatting, Plotly charts, and browser animation.
`backend/src/api` owns HTTP transport, Pydantic contracts, CORS, OpenAPI, and error mapping.
`backend/src/astrodynamics` is a framework-independent package that owns all physical models and
can be tested or used from Python without starting a web server.

Dependencies point inward: frontend → HTTP API → scientific core. The scientific core imports
NumPy, SciPy, Astropy, and lamberthub, but never FastAPI or TypeScript.

## Earth–Mars data flow

1. The browser submits an inclusive UTC departure range and time-of-flight grid.
2. Pydantic validates basic shape and bounds; domain validation enforces ordering and cell limits.
3. The core caches Earth departure and Mars arrival ephemeris states for the request.
4. Astropy barycentric ICRS body and Sun states are differenced at the same TDB instant.
5. Each grid cell independently solves the Izzo zero-revolution, prograde, low-path branch.
6. One canonical metrics module calculates departure v∞, C3, and arrival v∞.
7. Failures become null grid cells and warning counts; successful candidates remain usable.
8. The API returns candidates plus rectangular plot data and diagnostics.
9. Plotly reshapes the departure/TOF grid for either departure/arrival or departure/TOF views.
10. Selecting a candidate requests fresh trajectory samples; the browser animates returned states.

## Mission Builder: missions with requirements

`app/mission-builder/builder.tsx` holds three missions. Two of them, *watch* and *contact*, share one screen
(`designer.tsx`); the Mars mission keeps its own (next section). `lib/mission-kinds.ts` describes the inputs and goals of the two,
`use-work.ts` keeps the designs and their answers, `requirements.tsx` draws the table and the chain of effects, and
`report.tsx` the printable page.

1. Every design is sent on its own to `mission-design/watch` or `mission-design/contact`, with goals, place and stations.
2. `mission_design.py` calls the public functions of `link_budget`, `earth_observation`, `spacecraft_budget` and
   `lunar_relay`, and turns their numbers into requirements: goal, result, margin, state and a reason. It adds no physics.
3. A calculation that fails gives `null` for its own requirements only. Their state is `unknown`, never `met`.
4. The browser stores each answer with the exact request it belongs to. When the request of a design changes, its numbers are shown
   as out of date. A late answer to an older request is dropped.
5. The answer also holds the numbers in between and the requirements they feed. The browser compares two answers and lists what
   changed on the way. It decides no state itself.
6. `…/best` tries every combination of a fixed range on the server and returns the best one with a small map.

**The mission file.** `lib/mission-file.ts` writes and reads a JSON file on the reader's computer: goals, place, every design and
its results, with units in the names. Nothing is sent anywhere and the server keeps nothing. After opening a file the page
calculates again and compares with the saved results. The desktop window allows downloads for this one purpose.

## Mission Builder and Mission Timeline

The transfer laboratory passes a departure and arrival date to `/mission-builder` in the URL.
The builder also provides an editable Mars 2033 rehearsal. It sends a submitted snapshot to
`POST /api/v1/missions/earth-mars/plan`. FastAPI validates the schema and delegates to
`astrodynamics.mission.build_mission_plan`. The core enforces a single departure and up to
31 inclusive daily arrivals, uses the existing grid solver and evaluates separate launcher
and spacecraft limits for every successful cell.

The selected transfer and, when distinct, the earliest arrival use the same trajectory sampler.
The latter supplies only a comparison path. Failed dates are explicitly reported. If propagation
fails for the selected date the first usable alternative supplies the displayed date and budget.
The response carries positions, UTC labels, elapsed TDB days, heliocentric speeds and the
integrated endpoint residual. The original trajectory API retains its previous response shape.
The client projects returned samples onto a canvas, indexes all bodies by the same sample and
discards superseded responses. Edits mark the previous result stale until applied.

## Restricted N-body comparison

Mission Builder requests `POST /api/v1/missions/earth-mars/cruise` on demand for the
selected departure, flight duration and symmetric boundary exclusion. The route delegates
to `astrodynamics.cruise.compare_cruise`. The core reconstructs the same Lambert solution,
samples the reference coast, builds request-local splines of Sun-relative ephemerides,
then integrates the free and retargeted spacecraft arcs. An auxiliary integration
removes Earth's direct and indirect accelerations. The result supplies 121 common epochs,
positions, speeds, vector difference norms and ideal impulse magnitudes.

The comparison is independent of the daily search and uses its own playback clock.
The front end plots returned values and projects positions on ICRS X–Y. A change of
transfer or boundary discards stale responses. A failed retargeting or Earth sensitivity
run leaves the main comparison available. A failed free coast leaves the mission plan
available. Desktop smoke tests open the comparison and check its default separation.

## Orbital-elements data flow

1. The browser submits either one Cartesian state or six classical elements plus central-body μ.
2. Pydantic validates vector lengths, finite ranges, angle bounds, sample count, and positive μ.
3. The scientific core calculates angular momentum, node and eccentricity vectors, specific energy,
   conic classification, orbital geometry, and the deterministic singular-case convention.
4. Reverse conversion forms position and velocity in perifocal coordinates and rotates them into
   the user-supplied inertial axes with Ω, i, and ω.
5. The core samples the same osculating conic: 0..2π for closed orbits and a finite physical branch
   inside the asymptotes for open conics.
6. Both endpoints return the same analysis schema, so the frontend renders results without formulas.
7. Plotly draws the supplied samples and moves a marker uniformly in true anomaly; the UI explicitly
   labels this as representative geometry rather than time-accurate propagation.
8. Preset bodies add a documented mean radius. The core flags conics whose periapsis intersects that
   sphere; Plotly renders the sphere in km at the same coordinate scale as the orbit.

## Maneuver-analysis data flow

1. The browser supplies circular initial/final radii, a bi-elliptic intermediate radius, a total
   inclination change, central-body μ, mean radius, and plot sample count.
2. Pydantic validates public bounds; the scientific core enforces distinct, above-surface circular
   radii and an intermediate radius larger than both boundary orbits.
3. The core applies circular speed and vis-viva to calculate Hohmann and bi-elliptic burn magnitudes
   and two-body half-period coast times.
4. Pure plane-change costs are evaluated at the initial circular orbit, final circular orbit, and
   the slowest Hohmann apsis using vector geometry.
5. SciPy bounded scalar minimization splits the requested inclination change across both Hohmann
   burns and compares the vector-combined result with a separate-maneuver baseline.
6. The core returns focus-centred transfer and inclined-circle samples. Plotly only renders those
   physical arrays; it does not reproduce the maneuver equations in TypeScript.
7. Each maneuver includes ordered burn events with direction and Δv. The browser associates those
   events with core-generated path endpoints, pauses the representative animation, and displays
   current and cumulative impulse without recalculating maneuver physics.

## Frame and time convention

Milestone 1 uses an instantaneous Sun origin with axes parallel to ICRS. This is formed by
subtracting the Astropy Sun barycentric state from a planet's barycentric ICRS state. Position
and velocity use the same epoch and axes. Civil input dates mean 00:00:00 UTC; Astropy evaluates
the corresponding TDB instant. This convention is repeated in docstrings, API diagnostics, and
the UI methodology.

Orbital-state conversion has no built-in epoch or named frame. Position and velocity must already
share one central-body-centered inertial Cartesian frame. The API repeats that frame contract and
the supplied gravitational parameter in every response.

## Plotting strategy

The API returns physical data, not images or videos. `space-scene.tsx` draws every orbit on a canvas in an
orthographic view. It sorts paths in front of and behind the central body, lights the globe, places labels
and adds a scale bar. It interpolates linearly between API samples for smooth motion and never propagates.
Bodies use their supplied radius at the scale of the orbit. Heliocentric scenes enlarge the Sun and planets
and say so. Globes and flat maps use the bundled NASA pictures of the Earth and the Moon.

`lib/view-input.ts` gives every interactive view the same controls: drag to turn, wheel or pinch to zoom at the
pointer, Shift + drag to move, and arrow keys. A wheel gesture that started on the page keeps scrolling the
page. The camera eases toward its goal instead of jumping. `lib/globe-view.ts` paints the globes with WebGL and
falls back to a coarser picture without it. The 5400×2700 Earth map loads only when a view is strongly magnified.
`components/expand-button.tsx` fills the screen with a view.
`app/stage.css` holds the look of all animated panels.

**On-board view.** Any moving craft in `space-scene.tsx` offers it. The camera sits at the interpolated craft
position and uses a perspective lens; it draws the same API samples and computes no new motion. "Ahead" follows the
drawn path. Near a body, up points away from it; far from every body, up is north. Where a planet-to-planet path runs
through a body's centre, the camera waits beside the body and the caption says so. `onboard: false` turns the view
off for scenes that are not to scale (the three Docking scenes) and for the sky dome in Satellite passes. The
close-up in Collision avoidance keeps your satellite still, so it has none; "Around the Earth" does. The
Landing simulator and Sun–Earth–Moon have their own renderers and no on-board view.

**Guide.** `lib/guides.ts` holds the steps for every page. Each step names a CSS selector, and `components/guide.tsx`
draws a frame around that element and scrolls to it. A step whose element is not on the page yet says so. When a
module's controls change, check its steps too. The "?" button is in `components/site-header.tsx`.

`playback.tsx` drives scenes with animation frames and supports speed, scrubbing, event marks and pauses at
burns. It respects the reduced-motion setting. `line-chart.tsx` draws lines and histograms with a tooltip,
reference lines, a playback cursor and a data table. Plotly remains for the Earth–Mars porkchop heatmap.
High-value masking there is display-only.

The orbital-elements animation is uniform in true anomaly and the maneuver animation is uniform along the
path. Both say that they are not in real time.

## Page structure — 2026-12-25

`frontend/lib/labs.ts` is the single list of groups and modules, with each module's question and plain
description. The header, home page, module index and page metadata all read it. `ModulePage` gives every
page the same order: coloured group band, plain words, the tool, then a closed **Go deeper** section with
the derivation, symbols, limits and sources. `LabPage` fills that section from a `LabGuide`.

`components/math.tsx` draws the formulas with KaTeX while the page is built. An `equation` is a list of LaTeX lines, and every
sentence, symbol and limit of a guide may hold `$...$` maths. Write them with the `tex` tag of `lib/tex.ts`, so that backslashes
need no escaping. Import `math.tsx` only from server components, otherwise KaTeX itself goes to the reader.

`app/design.css` holds the colour tokens. A `data-group` attribute sets `--fill`, `--on-fill`, `--accent`
and `--on-night` for everything inside it, so components never name a group's colour. `lib/glossary.ts`
holds the meanings behind the "?" buttons. The product name lives in `lib/brand.ts`.

Small figures in `lib/figures.ts` are generated by `scripts/draw_figures.py` from the scientific core.
Run it again after changing an orbit or mission. It also draws the pictures on eight module cards from computed
paths (`FIGURES.art`); `components/lab-art.tsx` holds the hand-drawn symbols of the other modules.
The script also projects the Earth's coastlines (`scripts/data/land-110m.json`, Natural Earth, public domain) and
the Moon's dark plains (`scripts/data/moon-maria.json`) into the small globes that `DrawnGlobe` shows.
`scripts/trace_moon.py` traced the plains from the bundled NASA Moon map.

## Satellite passes, docking and lunar launch — 2026-12-25

| Page | Route | Science |
| --- | --- | --- |
| `labs/satellite-passes.tsx` | `ground-tracks/passes` | `satellite_passes.py`, `sgp4.py` |
| `labs/rendezvous.tsx` | `rendezvous/docking` | `docking.py` |
| `labs/lunar-ascent.tsx` | `lunar-ascent/plan` | `lunar_ascent.py` |
| `labs/ground-network.tsx` | `ground-network/analyze`, `ground-network/sites` | `ground_network.py`, `ground_tracks.py`, `windows.py` |
| `labs/link-budget.tsx`, `land-scene.tsx` | `terrain/land` | `horizon.py` (places of the square), `api/terrain_data.py` (heights) |
| `labs/constellations.tsx` | `constellations/analyze` | `constellation.py`, `ground_tracks.py`, `windows.py` |
| `labs/lunar-relay.tsx` | `lunar-relay/analyze` | `lunar_relay.py`, `sun_earth_moon.py`, `ground_tracks.py`, `windows.py` |
| `labs/atmospheric-entry.tsx` | `atmospheric-entry/analyze` | `atmospheric_entry.py`, `air.py` |
| `labs/launch.tsx` | `launch/analyze` | `launch.py`, `air.py` |
| `labs/asteroid-deflection.tsx` | `asteroid-deflection/analyze` | `asteroid_deflection.py` |
| `labs/earth-observation.tsx` | `earth-observation/analyze` | `earth_observation.py`, `store.py`, `windows.py` |
| `labs/pointing.tsx` | `pointing/analyze` | `pointing.py` |
| `labs/spacecraft-budget.tsx` | `spacecraft-budget/analyze` | `spacecraft_budget.py`, `eclipse_power.py`, `link_budget.py`, `pointing.py` |
| `app/mission-builder/designer.tsx` | `mission-design/{watch,contact}` and `…/best` | `mission_design.py` |
| `labs/link-budget.tsx` | `link-budget/analyze` | `link_budget.py`, `rain.py`, `horizon.py`, `ground_network.py`, `windows.py` |

`store.py` follows anything that is made, kept, used and lost: pictures in a memory and energy in a battery. `air.py` is the
air for flights that start or end on the ground. Both know nothing about the modules that use them.
The routes of the group *The satellite itself* are in `api/routes/spacecraft.py`, whole missions in `api/routes/mission_design.py`.
`windows.py` joins, overlaps and measures time windows. It knows nothing about orbits, so any module can use it.
The ground-network answer holds every combination of the chosen stations, so switching a station off needs no new request.
Clicking the map of the best place changes the inputs and runs the exact calculation through `Lab`'s `change` function.
The lunar-relay answer does the same for every combination of relays. `windows_above` refines all peaks and crossings of a
study at once on arrays, which keeps a month with six relays and six stations at about two seconds.
The constellation answer holds every arrangement of the same satellites, so the dots of the comparison need no new request.
Choosing one, or a place on its map, changes the inputs and runs the exact calculation, as in Ground stations.
`components/stations.tsx` holds what the station modules share: the picker, names, time format and coloured strips.
`components/moon-site.tsx` holds the Moon map for choosing a place, shared by Launch from the Moon and Lunar relay.
`Lab` keeps the previous result and hands it over with a list of changed inputs. `Compare` draws both side by side.
It lives only in memory and is gone when the page closes.

**Challenges.** `challenges.py` turns the result of a module into conditions, each with a value, a limit and a verdict, and
checks that the fixed inputs were kept. The routes call it only when a request asks for a challenge. The browser receives
the verdict and never decides it. `components/challenge.tsx` draws the goal, the conditions and the difference from the try
before. `Lab` shows it for any module that passes a `challenge`; Mission Builder and the landing simulator use the panel
directly. The words are in `lib/challenges.ts`. `?challenge` in the address opens a page with its challenge.
For the landing near Shackleton, `polar_descent.py` places the flight plane on the Moon and follows the view of the Earth.
The running totals travel with every step, as the state of the lander does.

Two files in `api` use the internet at run time, and only they do. `satellite_data.py` asks CelesTrak for the orbit data of
one listed satellite, keeps the answer for two hours and hands plain mean elements to the scientific package.
Only the catalogue number leaves the computer. When the request fails, the page says so and offers a satellite
of the user's own, which needs no data. The browser never calls CelesTrak itself.

`terrain_data.py` turns a place into a `Horizon`, a skyline with one angle per degree. Listed towns come from
`astrodynamics/data/horizons.json`, written by `scripts/make_horizons.py`. Any other place is read from Terrain Tiles on
Amazon S3, about 25 small PNG files, and only when the hills are switched on. The tile numbers show the area, not the
person. Skylines of the last 64 places stay in memory and nothing is written to disk. The geometry is in `horizon.py`,
which gets plain heights and knows nothing about files or tiles. The small PNG reader avoids an image library.

**Heights in pictures.** The same map appears at two sizes, and `scripts/make_relief.py` writes both files.

- *The whole Earth:* `frontend/public/textures/earth-heights.png`, 4096×2048 grey values with height = 8849 m × (g/255)².
  The shader in `lib/globe-view.ts` follows each line of sight through this layer, so mountains hide what is behind them.
  `space-scene.tsx` offers the scale of the mountains. The file loads only when an Earth is drawn large enough.
- *Around a station:* `astrodynamics/data/lands.npz`, 161×161 points over 28 km for every listed town. Other places are read
  from the tiles by `terrain_data.land_of`. `lib/land-view.ts` builds the surface and draws it with WebGL, true to scale, and
  `land-scene.tsx` adds the camera, the path of the satellite and the skyline of the calculation.

Both are pictures. No result depends on them; the hidden time comes from the skyline alone.

`components/place-dialog.tsx` is the globe for choosing a place of one's own. `lib/places.ts` reads coordinates in the ways map
apps write them. An own place travels in the inputs as `latitude,longitude,name`.

## Orbit gallery, mission replay and landing simulator — 2026-12-25

`orbit-gallery/explore`, `missions/replay` and `landing-simulator/{prepare,step}` call `orbit_gallery.py`,
`mission_replay.py` and `landing_simulator.py`. Tracked mission states are packaged JSON, so nothing is
downloaded at run time. `mission_stories.py` holds the dates and texts of the missions, and
`data/published_flights.json` the solved start states of flights without a tracking file. Sources are in
[docs/REAL_MISSIONS.md](docs/REAL_MISSIONS.md). The landing simulator is stateless: the browser sends the complete flight state
with the controls and receives samples every 0.1 s, which it only interpolates and draws
(`lib/lander-view.ts`). See [docs/ORBITS_MISSIONS_AND_LANDING.md](docs/ORBITS_MISSIONS_AND_LANDING.md).

## Advanced laboratory data flow — 2026-12-16

`components/labs/*` describe each form and its results. `components/lab.tsx` sends the request, keeps the
previous result visible while a new one runs, and ignores late responses. Requests pass through the
same-origin proxy to `api/routes/advanced.py`, which validates ranges and calls one scientific module.

## Cislunar data flow — 2026-12-19

`components/labs/cislunar.tsx` sends one request to `/api/v1/cislunar/analyze`. The route builds a
`CislunarDesign` and calls `cislunar.analyze_cislunar_orbit`, which takes a cached family from `cr3bp.py`,
corrects an exact-period member when asked, and returns sampled paths, family tables, the drift study,
manifold paths and a zero-velocity mask. The browser only draws them: the scene and the mask map do not
integrate or evaluate the potential.

## Sun–Earth–Moon data flow — 2026-12-19

`components/labs/sun-earth-moon.tsx` keeps a clock (live, time-lapse or a chosen date) and requests a
UTC window from `/api/v1/sun-earth-moon/analyze`. The route calls
`sun_earth_moon.analyze_sun_earth_moon`, which reads Astropy's built-in ephemeris, rotates to J2000
ecliptic axes and returns sampled positions, body-fixed-to-ecliptic matrices (pole matrix and spin
angle), lighting, overhead points, principal lunar phases and context tracks. Between samples the page
blends values linearly (positions by direction and length) and composes `pole · Rz(angle)`, as the
response documents. `lib/globe.ts` only paints: it maps screen pixels through the supplied matrix
onto the NASA surface maps in `frontend/public/textures` and shades them with the supplied Sun
direction. A new window is fetched before the clock leaves the current one.

## Earth–Moon transfer data flow — 2026-12-19

`components/labs/lunar-transfer.tsx` sends the form twice to `/api/v1/lunar-transfer/design`, first
with `kind: "direct"` and then with `kind: "low-energy"`, and shows the direct result while the second runs. The
route builds a `TransferDesign` and calls `lunar_transfer.design_lunar_transfer`. That function surveys
departures, corrects them with Newton's method and returns sampled paths in inertial and Sun–Earth
rotating axes, an arrival view in perilune axes and the burn budget. The page only resamples and
draws those samples; it does not integrate.

## Mission design and operations data flow — 2026-12-19

Five laboratories and two follow-up studies keep the same boundary.

| Page | Route | Science | Notes |
| --- | --- | --- | --- |
| `lunar-landing.tsx` | `lunar-landing/plan` | `lunar_landing.py` | Guidance, RK4 braking, site light |
| `lunar-mission.tsx` | `lunar-mission/plan` | `lunar_mission.py` | Calls `lunar_transfer` and `lunar_landing`; closes the mass loop |
| `conjunction.tsx` | `conjunction/assess` | `conjunction.py` | Kepler propagation and STM; Pc quadrature |
| `orbit-determination.tsx` | `orbit-determination/fit` | `orbit_determination.py` | Station rotation from `ground_tracks`; Kepler STM partials |
| `orbit-lifetime.tsx` | `orbit-lifetime/plan` | `orbit_lifetime.py` | Averaged drag equations, disposal search |
| `departure-scan.tsx` (in the transfer lab) | `lunar-transfer/scan` | `lunar_transfer.scan_direct_departures` | One cached solve per date; failures are listed |
| `station-keeping.tsx` (in the CR3BP lab) | `cislunar/station-keeping` | `station_keeping.py` | Uses `cr3bp` families, monodromy and equations |

`lunar_mission.py`, `spacecraft_budget.py` and `mission_design.py` compose other laboratories. They call their public functions,
so their caches and validation apply unchanged. Every new module keeps a bounded `lru_cache` of
frozen designs and returns deep copies. Random draws (tracking noise, navigation and burn errors) use
`numpy.random.default_rng` with a seed from the request, so results are reproducible. The follow-up
studies post from their own small forms with the shared `calculate` helper. The Next.js proxy
allow-lists every new route.

## Testing strategy

The backend suite covers units, barycentric-to-heliocentric frame conversion, Lambert endpoint
closure, canonical v∞/C3 metrics, inclusive grid generation, two-body energy/angular-momentum
conservation, health, API integration, and the full 2033 regression. Frontend validation uses
strict TypeScript, ESLint, and a production build. Orbital-state coverage adds a published reference
case, bidirectional round trip, circular/equatorial convention, hyperbolic branch, parabolic state,
invalid radial state, sampling, and both API directions. Future critical UI behavior should gain browser
component tests when a stable testing harness is selected.
Maneuver coverage adds a LEO-to-GEO Hohmann reference, a high-radius bi-elliptic crossover,
zero-angle reduction, plane-change vector geometry, combined-burn savings, validation failures,
plot sampling, and an API integration case.

Advanced-laboratory coverage is listed in [docs/ADVANCED_LABS.md](docs/ADVANCED_LABS.md#checks).

`node scripts/page-requests.cjs > ../backend/tests/data/page_requests.json`, run in `frontend`, reads the ready examples of all
pages and stores the requests they send. `test_page_requests.py` sends each one and expects an answer. Where Node.js is installed, it
also checks that the stored file still matches the pages. `test_review_2027.py` holds tests for the calculations that the review
of 2027-01-01 corrected.

## Errors

The scientific core raises its own exceptions and the routes turn them into 422 with a sentence. `invalid_request_handler` names the
wrong field without repeating the input, because NaN has no place in JSON. `UnexpectedErrors` catches everything else inside CORS, logs
it and answers 500 with a sentence. Without it the browser would hide the answer and the page would report an unreachable server.

## Web version

`npm run build:site` exports the pages, as the desktop build does. With `NEXT_PUBLIC_API_URL` the browser asks the calculation
server directly, so no Next.js process runs. `HOSTED` in `lib/brand.ts` follows that variable and switches on what only the web
version needs: asking again while the server wakes up, the waiting note, the download link and the section about data.

`create_app(settings)` in `api/main.py` assembles the API. With `PUBLIC_SERVICE=1` it adds `api/public_service.py` around the
routes: an allowance of calculation time for each visitor, a queue with at most six places for each, and remembered answers. CORS stays outermost, so the browser can
read a refusal. The scientific package and the routes know nothing about it. The state lives in the middleware object of one process
and is gone after a restart. Setup and limits: [docs/WEB_VERSION.md](docs/WEB_VERSION.md).

The API is synchronous and bounded to 10,000 grid cells. A future service may move dense searches to a worker without changing the
scientific package. No database is needed.

## 2026-09-05 final laboratory pass

The root route now shares the orbital-elements laboratory. Shared navigation exposes the six
implemented laboratories; placeholder portfolio cards are removed. The existing scientific
boundaries and all calculation walkthroughs are retained.

Browser requests use same-origin `/api/v1/...` by default. A Next.js Node route allows only the
eight supported calculation endpoints and forwards JSON to runtime `API_URL`; this avoids exposing
container hostnames and removes the previous localhost/CORS coupling. Scientific formulas stay
in Python. `SITE_URL` is an explicitly trusted metadata origin, never an untrusted Host header.

Mission dates are modern UTC civil midnights (1972–2099); elapsed dynamics and sampled planet
positions use common TDB instants. Cached ephemeris buffers are immutable. Per-epoch ephemeris
failures are retained as per-cell diagnostics rather than aborting an otherwise valid grid.

Result displays snapshot their central body, label stale inputs, and reset animations when the
completed result changes. Mission summaries and ranking use the response optimization metric.
The local launcher supervises the API and production frontend; Docker production wiring is
included separately. No remote deployment is configured.


## Earth laboratory data flow — 2026-09-05

1. Three page routes share `EarthLabPage`, `EarthLab`, and mode-specific transport types. The form
   serializes only that mode's supported fields through the existing same-origin allowlist.
2. Thin Pydantic routes in `api/routes/earth_labs.py` validate requests and call the scientific core.
3. `kepler.py` advances elliptic elements by mean anomaly and Newton iteration without time stepping.
   `earth_labs.py` separately integrates Cartesian states with adaptive DOP853 and optional J₂,
   co-rotating exponential drag, and direct-minus-indirect solar/lunar accelerations.
4. Earth axes are the fixed mean equator/equinox of the input epoch. ERFA `pmat06` defines the
   GCRS-to-mean rotation. Approximate built-in geocentric ephemerides use this same fixed basis.
5. `ground_tracks.py` independently propagates two-body states, transforms mean-of-epoch to GCRS
   to ITRS with `c2t06a`, then produces WGS84 subpoints and local east/north/up station geometry.
   It advances TT SI seconds, uses UTC as an explicitly approximate UT1, and sets polar motion zero.
6. Access detection has its own <=20-second grid, refined local maxima and bracketed roots. It is
   independent of plot resolution; already-active study boundaries are explicitly flagged.
7. Responses carry physical arrays, diagnostics, frame labels, UTC epoch and model notices. React
   renders orbit/map plots, element histories and access tables; playback indexes uniform time
   samples. Body sphere geometry and map seam splitting are display work only.
8. Maps use the bundled NASA Blue Marble picture, with no runtime map service. The Natural Earth outline
   is used only for the small drawings, not for maps.

Scientific tests add analytical orbit closure, independent Kepler/DOP853 agreement, the J₂
potential gradient and conserved total energy/axial momentum, secular nodal trends, drag unit
conversion, third-body tidal limits, ephemeris interpolation, frame/geodetic round trips, near-GEO
longitude stability, access crossings/clipping/grazing and all three HTTP contracts.

## Desktop distribution

The desktop build exports the Next.js pages as local HTML and assets. The native window uses WebKit on macOS and WebView2 on Windows. A bundled CPython runs the existing FastAPI app in the same process on an OS-assigned IPv4 loopback port. API routes take precedence over the static UI mount. Requests from the interface use the same origin, and closing the window shuts down the server. The standalone web build continues to use its Next.js runtime proxy.

The packages contain the uv-managed interpreter and platform-specific libraries resolved by `backend/uv.lock`. The desktop dependency group supplies the window implementation. GitHub Actions extracts each ZIP on its target OS, checks the initial orbit, opens Mission Builder, checks that the ready satellite mission meets its four requirements, verifies the Mars 2033 C₃ and budget status and advances to the arrival timestamp before publishing a tagged release.
