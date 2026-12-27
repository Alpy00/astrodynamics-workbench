# Trajectarium

*A spaceflight workbench. Formerly Astrodynamics Workbench.*

**Try it in the browser: <https://trajectarium.app>** The calculation server is small and sleeps when nobody
uses it, so the first result can take a moment. The downloads run on your own computer and need no server.

Trajectarium has 35 modules in six groups. Each one starts with a question in plain words, shows a
computed result in an interactive scene, and keeps the full maths one click away.

| Orbit basics | Around the Earth | The satellite itself | To the Moon | To the planets | Real missions |
| --- | --- | --- | --- | --- | --- |
| Orbit gallery | Satellite passes | Earth observation | Landing simulator | Earth–Mars transfers | Mission replay: |
| Orbital elements | Ground stations | Pointing | Sun, Earth and Moon | Venus gravity assist | eight flights to the Moon, |
| Maneuvers | Constellations | Eclipse and power | Earth–Moon transfers | Low-thrust transfer | three to Mars, |
| Propagation | Docking | Link budget | Earth–Moon orbits | Mars arrival | three to the giant planets, |
| Perturbations | Launch to orbit | Spacecraft budget | Lunar landing | Delivery accuracy | a comet, an asteroid and a car |
| | Atmospheric entry | **Mission Builder** | Launch from the Moon | Asteroid deflection | |
| | Satellite tracking | | Lunar relay | | |
| | Collision avoidance | | Moon mission budget | | |
| | Lifetime and disposal | | | | |

Every module lists its equations, units,
reference frame and limits. The models are for learning and preliminary study, not flight operations.

## New in 2.0.1

Version 2.0.0 has a tag but no downloads: the automatic check of its packages opened the wrong mission and stopped.

**Design a whole mission, change one thing, and see which requirement breaks and why.**

- **Mission Builder** opens with two new missions: a satellite that watches Istanbul, and contact with a team at the south pole of
  the Moon. You write what the mission must do. A table shows goal, result and margin for every requirement, and says "could not
  be evaluated" when a result is missing. Copies of a design stand side by side, outdated numbers are marked at once, and "Find
  the best" searches a small range completely. A mission is saved to a file on your own computer, and the report can be printed.
  The Mars mission stays. See [docs/MISSION_BUILDER.md](docs/MISSION_BUILDER.md).
- **Earth observation** shows when a satellite can photograph a place, how sharp the picture is and when it reaches the ground.
  See [docs/EARTH_OBSERVATION.md](docs/EARTH_OBSERVATION.md).
- **Pointing** turns a satellite from picture to picture with reaction wheels. See [docs/POINTING.md](docs/POINTING.md).
- **Spacecraft budget** weighs a satellite whose parts depend on each other, and marks every number as input, estimate or
  calculation. See [docs/SPACECRAFT_BUDGET.md](docs/SPACECRAFT_BUDGET.md).
- **Atmospheric entry** flies a capsule home at three angles. It is compared with the flight of Stardust. See
  [docs/ATMOSPHERIC_ENTRY.md](docs/ATMOSPHERIC_ENTRY.md).
- **Asteroid deflection** pushes an invented asteroid off its path. It is compared with the published result of DART. See
  [docs/ASTEROID_DEFLECTION.md](docs/ASTEROID_DEFLECTION.md).
- **Launch to orbit** flies the same rocket twice with a different lean. It is compared with the first stage of Apollo 11. See
  [docs/LAUNCH.md](docs/LAUNCH.md).
- **Lunar relay** puts up to six relay satellites around the Moon, finds every silence between a team on
  the surface and the stations on Earth, names its cause, and shows what is left when one relay breaks. Its gaps are
  checked against the published ones of Lunar Pathfinder. See [docs/LUNAR_RELAY.md](docs/LUNAR_RELAY.md).
- **Constellations** arranges the same satellites in every possible way and shows how long each way
  leaves a place without one. Twelve satellites leave Istanbul alone for 39 or for 10 minutes, depending only on the shift
  between their planes. A world map, the closest approach and the height for full cover are included. See
  [docs/CONSTELLATIONS.md](docs/CONSTELLATIONS.md).
- **Challenges** give four modules a goal: Connect the Moon in Lunar relay, Save the Mars mission in Mission Builder,
  Land near Shackleton in Landing simulator and Rescue in Orbit in Docking. The page checks every try and shows what changed
  since the last one. Tests prove that each can be won. See [docs/CHALLENGES.md](docs/CHALLENGES.md).

## New in 1.3.0

This release also holds the work planned as 1.2, which was never published on its own.

- **Ground stations** is a new module. It joins the contact times of up to six stations, shows the longest silence
  and finds the place on Earth where one more station helps most. See [docs/EARTH_LABS.md](docs/EARTH_LABS.md).
- **Link budget** is a new module. It follows the radio signal through every pass, shows when it is too weak for the
  data, and finds the dish, power or speed that uses the passes best. Its formulas reproduce a published Voyager 2
  link. Real hills from a height map, rain, the direction of the satellite's antenna and the width of the radio channel
  can be switched on, and a list shows what each one costs. The land around the dish is shown in 3D from real heights,
  from above or standing beside the dish. See [docs/EARTH_LABS.md](docs/EARTH_LABS.md).
- **Any place can be a station.** Pick a city, click a globe or paste coordinates from a map app.
- **Mountains** rise from the Earth in close views, from a world height map. You can set them to their true scale.
- **Compared with your last try** shows what changed between two runs in Ground stations and Link budget.
- **Launch from the Moon** plans a flight from any point on the Moon to a chosen orbit. It is checked against
  the Apollo ascent plan. See [docs/LUNAR_ASCENT.md](docs/LUNAR_ASCENT.md).
- **Real missions** grow from seven to seventeen, with flights by ISRO, KARI, ispace, Intuitive Machines, the UAE
  Space Agency, CNSA, ESA, JAXA and SpaceX. Every source and result is in
  [docs/REAL_MISSIONS.md](docs/REAL_MISSIONS.md).
- The **Around the Earth** modules are rebuilt around everyday questions: when the Space Station passes over you,
  how a ship docks step by step, and which battery a satellite needs. See [docs/EARTH_LABS.md](docs/EARTH_LABS.md).
- Animations have one camera control, a speed control, larger panels and a full-screen button.
- The Moon uses a sharper NASA picture, and orbits around the Moon are drawn on a Moon map.
- **On board** puts the camera in the spacecraft. Look ahead, back or at a planet, and drag to look around.
- The **?** button in the top bar explains the open page step by step and points at each part of it.
- **Venus gravity assist** now compares with a fair direct flight of up to 900 days. In all three examples Venus
  opens an extra launch date but costs more than the best direct flight.
- Small drawings show the real outlines of the Earth and the Moon, and the home page shows the Earth photographed
  by the Apollo 17 crew.

## New in 1.1.0

Version 1.1 has a new name, Trajectarium, and adds:

- **Orbit gallery** shows sixteen special orbits around the Earth, the Moon and between them.
- **Mission replay** flies seven real missions again with the program's own equations and shows how far
  the result is from the tracked path or the published numbers.
- **Landing simulator** lets you fly a lander to the Moon's surface, or watch the autopilot do it.
- A new design: five colour-coded groups, plain-language introductions, meanings for technical words and
  the full derivation under **Go deeper**.

Models and checks are in [docs/ORBITS_MISSIONS_AND_LANDING.md](docs/ORBITS_MISSIONS_AND_LANDING.md).

## New in 1.0.0

Version 1.0 adds the daily work of mission analysis and flight dynamics:

- **Lunar landing** flies a guided powered descent from lunar orbit. It shows what a wrong altitude
  estimate does to the landing, as on HAKUTO-R Mission 1, and when the site has sunlight and Earth in view.
- **Moon mission budget** joins the transfer, lunar orbit insertion and landing into one Δv and mass
  budget. It sizes one or two stages and shows how payload and margin drive the launch mass.
- **Collision avoidance** finds the closest approach between two satellites and computes the probability
  of collision on the encounter plane. It sizes the smallest along-track or radial burn that makes the
  pass safe.
- **Orbit determination** simulates range and range-rate tracking from real station sites and fits the
  orbit by batch least squares. It then compares the covariance with the true error.
- **Lifetime and disposal** follows drag decay for decades, checks the FCC 5-year and IADC 25-year rules
  and sizes the disposal burn.
- **Earth–Moon transfers** can scan a month of departure dates. **Earth–Moon orbits** adds a
  station-keeping Monte Carlo for halo orbits and NRHOs.
- New charts: an encounter-plane plot, a tracking-pass timeline, residual scatter, a mass breakdown bar
  and a Δv waterfall. Follow-up studies run inside the laboratories.

Models, default cases and checks are in [docs/MISSION_OPERATIONS_LABS.md](docs/MISSION_OPERATIONS_LABS.md).

## New in 0.9.0

- **Earth–Moon transfers** designs a 3–6 day direct transfer and a months-long low-energy transfer
  from the same parking orbit to the same lunar orbit, in a model with the real Moon and Sun. It
  compares their burns, propellant and sensitivity and shows how the Sun's tide makes the long
  route cheaper. The model and its checks are in [docs/LUNAR_TRANSFER_LAB.md](docs/LUNAR_TRANSFER_LAB.md).
- The Windows application removes the download block from its own .NET libraries before it opens the
  window. A copy unpacked from a downloaded zip no longer needs **Unblock** first.

## New in 0.8.0

- **Sun, Earth and Moon** shows where Earth and the Moon are right now, or at any time from 1972
  to 2099, as textured globes with their true orientation and sunlight. It follows the live clock or
  a time-lapse, and gives the Moon's phase, libration, the next lunar phases and the points where the
  Sun and Moon are overhead. The model and its checks are in
  [docs/SUN_EARTH_MOON_LAB.md](docs/SUN_EARTH_MOON_LAB.md).

## New in 0.7.0

- **Earth–Moon orbits** computes halo, near-rectilinear halo (NRHO) and Lyapunov orbits of the
  circular restricted three-body problem. It shows each orbit's family, how fast a small velocity
  error grows, the stable and unstable manifolds, and where the orbit's energy allows it to go.
  The model and its checks are in [docs/CISLUNAR_LAB.md](docs/CISLUNAR_LAB.md).

## New in 0.6.0

- **Venus gravity assist** searches Earth–Venus–Mars dates and compares the result with flying direct.
- **Low-thrust transfer** optimizes when an ion engine should thrust and how much propellant it needs.
- **Mars arrival** turns the approach into B-plane targets and compares a full capture burn with aerobraking.
- **Delivery accuracy** flies a seeded sample of imperfect launches through two course corrections.
- **Orbital rendezvous** plans a two-burn approach and checks the drift if the second burn fails.
- **Eclipse and power** finds every shadow pass, follows the battery and surveys a full year.
- The 3D scenes, playback controls and charts are new. Drag to rotate, use the buttons to zoom, and change the playback speed.

Models, default cases and checks are in [docs/ADVANCED_LABS.md](docs/ADVANCED_LABS.md).

## Download the desktop application

Download the ZIP for your system from [GitHub Releases](https://github.com/Alpy00/astrodynamics-workbench/releases/latest) and extract the entire archive. Version 1.0 and earlier are named Astrodynamics Workbench.

| Platform | Open after extraction |
| --- | --- |
| macOS 14 or later on Apple Silicon (M-series) | Move **Trajectarium.app** to Applications and double-click it. |
| Windows 10 or 11 x64 | Open **Trajectarium.exe** inside the extracted folder. Keep the runtime and web folders beside it. |

Both packages include Python, the scientific libraries, Mission Builder and every other module. Calculations run on your computer and can be used offline. Two features need the internet: Satellite passes reads the current orbit of a real satellite from CelesTrak, and Link budget reads a height map when you switch on the hills for coordinates of your own. The hills and the land of all listed towns are included. Closing the window stops the local service. Windows uses the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). These builds have no developer certificate or Apple notarization, so the operating system may ask you to approve the first launch.

## Try Mars 2033

Open **Mission Builder** and choose **Fly to Mars**. The rehearsal opens on the delayed 6 May 2033 departure and a 1 February 2034 arrival.

1. Choose **26 Apr · On time**, then **6 May · +10 days**. Both start with the original 26 January arrival. Watch how the launcher and capture requirements change.
2. Pick an arrival or open **Compare all arrivals**. With the example spacecraft, 31 January minimizes departure C₃. Arriving on 1 February costs slightly less capture Δv. Both fit the two limits.
3. Play **Mission Timeline**, drag the time slider or jump to injection, cruise or arrival. The dashed line uses the same launch and the earliest arrival in the window.
4. Edit the orbit altitudes, launcher limit, dry mass, propellant and specific impulse. Select a flyby or circular capture and apply the plan. You can also open a selected candidate from the Earth–Mars transfer lab.

This is an educational, idealized transfer. The launch stage supplies departure, and the spacecraft reserves all propellant for capture. See the [equations and JPL cross-check](docs/SCIENTIFIC_REVIEW.md#mars-2033-rehearsal).

## Compare gravity models

In **Mission Builder → Fly to Mars → N-body comparison**, select Position, Velocity or Orbits and play the cruise. The default Mars 2033 comparison begins five days after departure and ends five days before arrival. Switch to ten days at both ends to see how moving those checkpoints affects the result.

The reference uses solar gravity alone. The uncorrected spacecraft starts with the same state and also feels Earth, Moon, Mars, Venus, Jupiter and Saturn. A third curve shows an ideal correction experiment. The [scientific comparison](docs/SCIENTIFIC_REVIEW.md#restricted-n-body-cruise) explains why the separation measures cruise sensitivity and cannot be used as a Mars miss distance. The launch and capture budgets still use the two-body transfer.

## Run the source checkout on macOS

Double-click **Trajectarium Başlat.command** in this folder. The launcher checks dependencies,
starts both services, and opens http://localhost:3000. Keep its terminal open while working;
Ctrl+C stops the services it started. The first launch builds the interface. After
editing source, rebuild with `cd frontend && npm run build` before using this launcher again.

Prerequisites for a fresh installation: Node.js 20.9+ and Python 3.12 via uv. The launcher uses
`uv sync --frozen` and `npm ci` so installations retain the checked dependency versions.

See [the scientific review](docs/SCIENTIFIC_REVIEW.md) and
[the final verification record](docs/FINAL_VERIFICATION.md) for corrections and model limits.

## Architecture at a glance

```text
browser / Next.js App Router
        │ same-origin JSON through a runtime proxy
        ▼
FastAPI request/response layer
        │ validated Python values
        ▼
framework-independent astrodynamics package
        ├── Astropy built-in ephemeris
        ├── lamberthub Izzo 2015
        ├── SciPy two-body propagation
        ├── Cartesian / classical orbital-element conversion
        ├── Impulsive transfer and plane-change analysis
        ├── Independent elliptic Kepler and DOP853 Earth-orbit propagation
        ├── J₂, illustrative drag, differential Sun/Moon gravity
        ├── ERFA Earth orientation, WGS84 subpoints and station access
        ├── Powered Venus flyby and Sims-Flanagan low-thrust optimization
        ├── Mars B-plane targeting, aerobraking and Monte Carlo delivery
        ├── Two-burn rendezvous, conical eclipses and battery balance
        ├── Earth–Moon CR3BP periodic orbits, continuation, manifolds and station keeping
        ├── Four-body Earth–Moon transfers, guided lunar landing and mission budgets
        ├── Conjunction probability, batch orbit determination and drag lifetime
        ├── SGP4 satellite passes, docking phases and guided launch from the Moon
        ├── Atmospheric entry, launch to orbit and asteroid deflection
        ├── Earth observation, pointing and the mass and power of a satellite
        ├── Whole missions: requirements, margins and a complete search of a small range
        └── Seventeen real missions compared with tracked paths or published numbers
```

Internal scientific units are km, km/s, s, rad, km³/s², and km²/s² for C3. Earth and Mars
states are Sun-centered with axes parallel to ICRS. Input dates are UTC civil midnights; the
ephemeris is evaluated at corresponding TDB instants. Orbital-state inputs use a user-supplied
central-body-centered inertial Cartesian frame and gravitational parameter.
The Earth–Moon laboratory integrates in non-dimensional CR3BP units, converts them with named helpers,
and returns Moon-centred rotating-frame km, km/s and days.

The three Earth-orbit labs share fixed mean equator/equinox axes of the initial epoch. Their
altitude inputs are radial offsets from the WGS84 equatorial radius; ground-map output is geodetic.
Elapsed time is TT SI seconds and displayed dates are UTC. Ground tracks approximate UT1 as UTC
and set polar motion to zero. Drag uses user-adjustable illustrative density, not an atmospheric
forecast. See [the Earth laboratory contracts](docs/EARTH_LABS.md) for limits and examples.

## Run with Docker (development)

Prerequisite: Docker Desktop or Docker Engine with Compose.

```bash
cp .env.example .env
docker compose up --build
```

Open `http://localhost:3000`. FastAPI documentation is at `http://localhost:8000/docs`, and
the backend health endpoint is at `http://localhost:8000/health`.

## Run without Docker

Prerequisites: Node.js 20.9 or newer, npm, Python 3.12, and [uv](https://docs.astral.sh/uv/).

Terminal 1:

```bash
cd backend
uv sync
uv run uvicorn api.main:app --reload --port 8000
```

Terminal 2:

```bash
cd frontend
npm install
npm run dev
```

## Quality checks

```bash
cd backend
uv run ruff check .
uv run ruff format --check .
uv run pytest

cd ../frontend
npm run lint
npm run typecheck
npm run build
```

The 2033 full-grid regression intentionally uses tolerances rather than exact floating-point
equality. Astropy ephemeris data, time-scale tables, solver tolerances, and grid conventions can
produce small differences while preserving the validated launch-window region.

## API

- `GET /health`
- `POST /api/v1/missions/earth-mars/search`
- `POST /api/v1/missions/earth-mars/trajectory`
- `POST /api/v1/missions/earth-mars/cruise` accepts e.g. `{"departure_date":"2033-05-06","tof_days":271,"buffer_days":5}` and returns 121 common cruise epochs. Choose 5 or 10 days at each end.
- `POST /api/v1/missions/earth-mars/plan` compares 1–31 daily arrivals and returns budgets and a sampled timeline. Send a null `capture_altitude_km` for an unpowered encounter.
- `POST /api/v1/orbital-elements/state-to-elements`
- `POST /api/v1/orbital-elements/elements-to-state`
- `POST /api/v1/maneuvers/analyze`
- `POST /api/v1/propagation/analyze`
- `POST /api/v1/perturbations/analyze`
- `POST /api/v1/ground-tracks/analyze`
- `POST /api/v1/ground-network/analyze` joins the passes of up to six stations and finds the longest silence.
- `POST /api/v1/ground-network/sites` maps the longest silence with one more station at each place on Earth.
- `POST /api/v1/link-budget/analyze` gives the signal margin along every pass and the data that arrives.
- `POST /api/v1/missions/earth-venus-mars/search`
- `POST /api/v1/missions/earth-mars/low-thrust`
- `POST /api/v1/missions/mars-arrival/plan`
- `POST /api/v1/missions/mars-arrival/dispersion`
- `POST /api/v1/rendezvous/plan`
- `POST /api/v1/eclipse-power/analyze`
- `POST /api/v1/cislunar/analyze`
- `POST /api/v1/sun-earth-moon/analyze` returns positions, orientations and lighting for a UTC window.
- `POST /api/v1/lunar-transfer/design` designs a direct or low-energy transfer to a lunar orbit.
- `POST /api/v1/lunar-transfer/scan` solves the direct transfer for a series of departure dates.
- `POST /api/v1/cislunar/station-keeping` runs the halo/NRHO station-keeping Monte Carlo.
- `POST /api/v1/lunar-landing/plan` plans DOI, guided braking and terminal descent with site light.
- `POST /api/v1/constellations/analyze` compares every arrangement of the same satellites over one place.
- `POST /api/v1/lunar-relay/analyze` finds the contact between a team on the Moon and the Earth through relays. This route,
  `missions/earth-mars/plan` and `rendezvous/docking` also judge a challenge when the request holds `"challenge": true`.
- `POST /api/v1/atmospheric-entry/analyze` flies a capsule home at three angles.
- `POST /api/v1/asteroid-deflection/analyze` pushes an invented asteroid and follows it past the Earth.
- `POST /api/v1/launch/analyze` flies one rocket with two different leans.
- `POST /api/v1/earth-observation/analyze` finds the pictures of one place, their detail and their way to the ground.
- `POST /api/v1/pointing/analyze` turns a satellite from picture to picture.
- `POST /api/v1/spacecraft-budget/analyze` weighs a satellite and lists its power.
- `POST /api/v1/mission-design/watch` and `/contact` judge a whole mission against its requirements. `/watch/best` and
  `/contact/best` search a small range completely.
- `POST /api/v1/landing-simulator/shackleton` returns how high the Earth stands over the landing site for four weeks, and
  `POST /api/v1/landing-simulator/shackleton/step` flies the lander while watching that view.
- `POST /api/v1/lunar-mission/plan` closes the Moon mission Δv and mass budget.
- `POST /api/v1/conjunction/assess` computes the collision probability and the avoidance burn.
- `POST /api/v1/orbit-determination/fit` fits an orbit to simulated station tracking.
- `POST /api/v1/orbit-lifetime/plan` predicts drag lifetime and sizes the disposal burn.
- Interactive OpenAPI documentation: `/docs`

See [ARCHITECTURE.md](ARCHITECTURE.md), [PROJECT_PLAN.md](PROJECT_PLAN.md), and
[TASKS.md](TASKS.md) before extending the project. The commands and verification outcomes from
the initial build are preserved in [docs/EXECUTION_REPORT.md](docs/EXECUTION_REPORT.md).
Milestone 2 implementation and verification are recorded in
[docs/MILESTONE_2_REPORT.md](docs/MILESTONE_2_REPORT.md).
The maneuver-analysis contract and verification are in
[docs/MANEUVER_ANALYSIS_API.md](docs/MANEUVER_ANALYSIS_API.md) and
[docs/MILESTONE_3_REPORT.md](docs/MILESTONE_3_REPORT.md).

## Hosting / production

Calculations need a Python process with NumPy, SciPy, Astropy and lamberthub. The desktop downloads run it on your own computer.
A web version has two parts: ready-made pages, which any static host can serve, and one small calculation server in a container.
It runs on Railway at <https://trajectarium.app>.
[docs/WEB_VERSION.md](docs/WEB_VERSION.md) describes both parts, the limits for visitors and the steps for Railway.

For a server with Docker, use `docker compose -f docker-compose.production.yml up --build -d`.
The production file keeps the API private inside Docker and exposes the frontend on
127.0.0.1:3000 for a TLS reverse proxy. Supply your trusted SITE_URL in the root .env file.
The frontend reads API_URL at runtime (http://backend:8000 inside Docker); the browser uses
same-origin /api/v1 endpoints. Authentication, a domain and TLS configuration depend on the
selected hosting environment and are not provisioned here.

For local development, `frontend/.env.local` can override API_URL and SITE_URL; normally the
built-in localhost defaults are sufficient. NEXT_PUBLIC_API_URL makes the browser ask the API directly. The web version uses
it; leave it unset for the same-origin proxy.


## Build a desktop release

Install Node.js 22, Python 3.12 and uv. From the repository root on macOS or in a Bash shell on Windows, run:

```bash
(cd frontend && npm ci && WORKBENCH_DESKTOP=1 NEXT_PUBLIC_API_URL= npm run build)
python desktop/build.py --target macOS-arm64     # or Windows-x64
```

The ZIP is written to `dist/`. On its target OS, run `python desktop/test_archive.py <archive.zip>` to extract it and verify the default orbital calculation, the requirements of the ready satellite mission, Mars 2033 budgets, timeline arrival and N-body separation in the native window. The GitHub **Desktop applications** workflow runs both operating systems. Dispatch it on main with `publish=true` or push a tag matching the backend version (for example `v2.0.1`) to publish both verified archives.
