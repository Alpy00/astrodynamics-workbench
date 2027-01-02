# Tasks

## Now

- Let a few students try version 2.0. What stops them comes first.

## Next

- Before 2027-12-27: decide whether to renew `trajectarium.app` at Name.com.
- Before 2027-01-26: choose Railway's free plan on the *Plans* page and deploy both services again. The trial ends then, or
  earlier when its 5 dollars are used up.
- Ready-made first answers in the pages, so that a sleeping server does not delay the first view.
- Rename the GitHub repository to match the new name, Trajectarium. Then update `DOWNLOADS` in `frontend/lib/brand.ts` and the
  links in `README.md`.

## Completed — 2027-01-02 (not released)

- The 20 points of an outside error report, each reproduced first: six in the calculations (open results counted as met, pictures
  lost at the end of a study, lowest thrust of a lander, overfilled wheels, drawings of thin orbits, radio speed), nine in the pages
  (files with empty numbers, old search answers, lost Mars inputs, a hidden field that stopped a calculation, leaving a challenge
  and others) and five for reading and reaching everything (320 pixels, labels, contrast, search status, wording).

## Completed — 2027-01-01 (not released)

- A review of all code, physics, formulas and texts. 101 points corrected, with new tests for the calculations. The conventions that changed
  are in `DECISIONS.md`.
- All ready examples of the pages are sent to the calculations by a test.
- Tests that could not fail were rewritten: hyperbolic orbits, manoeuvres, collision probability with independent random satellites,
  upper air, orbit decay, docking thrust, SGP4 for low satellites, and the light and the dark sky of a pass.
- Negative numbers can be typed in every form, and number fields no longer follow the language of the browser.

## Completed — 2026-12-27 (after 2.0.1, not released)

- All 213 formula boxes under "Go deeper" are drawn as mathematics, with the same symbols in the sentences and the symbol lists.
  On a phone a long formula continues on the next line.
- Web version, open at <https://trajectarium.app>: exported pages, a calculation server with limits for
  visitors, a check script and a GitHub check of the container.
- The own address `trajectarium.app`, from Name.com's offer in the GitHub Student Developer Pack.
- A visitor's allowance is 120 seconds, enough to open every module once. Remembered answers still arrive when it is used up.
- The line "A spaceflight workbench" under the name, and a new picture for shared links with all six groups.
- The bar at the top fits every window width again. Between 900 and 1290 pixels its buttons ran out of the window.
- Sun, Earth and Moon asks for its positions at once. It used to wait four seconds when it was the first page opened.

## Completed — 2026-12-26 (2.0.1)

- Mission Builder: Watch a city and Talk to the Moon with goals, results, margins and reasons, copies with one change, outdated
  results marked, a complete search of a small range, a file on the reader's computer and a printable report.
- Spacecraft budget: mass and power solved together, every number marked as input, rule of thumb or computed.
- Pointing: turns with reaction wheels, a delayed controller, full wheels and skipped pictures.
- Earth observation: daylight chances for one place, detail, memory and the way to the ground. `store.py` for memories and
  batteries.
- Rescue in Orbit: docking and the battery of the station on one clock.
- Launch to orbit: two leans side by side, checked with the first stage of Apollo 11.
- Asteroid deflection: a push, the target plane and the best time, checked with DART.
- Atmospheric entry: three angles, load, heat and corridor, checked with Stardust. `air.py` with the 1976 standard atmosphere.
- A sixth group, The satellite itself, and a block for whole missions on the home page.
- Challenges with a shared frame for goals: Connect the Moon, Save the Mars mission and Land near Shackleton. Tests show that
  each can be won and that the easy answers fail.
- Constellations: every arrangement of the same satellites over one place, a world map, the closest approach and the height
  for full cover. Compared with Ground stations, a published group over Seoul and the height of Iridium.
- Lunar relay: up to six relays, both legs of the path, one cause for every silence, the loss of any relay or station, and
  an optional radio check. Compared with the published gaps of Lunar Pathfinder at three places.
- `windows_above` searches all peaks and crossings at once, which Link budget uses too.

## Completed — 2026-12-26 (1.3.0)

- Ground stations: joint contact of up to six stations, the longest silence, what each station adds, and a world map
  of the best place for one more. Time-window functions in `windows.py` are ready for later modules.
- Link budget: signal margin along every pass, data that arrives, the best single speed, and the dish or power that
  makes every second in view count. Checked against a published Voyager 2 link.
- Link budget, real conditions: hills from a height map, rain, antenna direction and channel width as switches, with the
  cost of each. Rain is checked against the ITU examples, hills against three real summits.
- Real heights: raised mountains on every close view of the Earth, and the land around each station in 3D, seen from above
  or from the dish. The highest point around Zermatt is checked against Monte Rosa.
- Any place as a station: click a globe or paste coordinates, in Ground stations and Link budget.
- Comparison with the previous run, in Ground stations and Link budget.
- Venus gravity assist: fair comparison with direct flights of up to 900 days, and the speed gained at Venus.
- On-board view in every scene that is to scale and has a moving craft.
- Step-by-step guide behind the "?" button for every module and the other pages.
- Small drawings use real coastlines and the traced dark plains of the Moon.
- Home page shows the Apollo 17 photograph of the Earth. Close views load a sharper Earth map.
- Phone layout: the top bar fits, and the playback time has its own row.

## Completed — 2026-12-25 (1.3.0)

- Playback speed in Mission Builder's timeline and every other animation.
- One camera control for all 3D views, a full-screen button and larger panels.
- Orbit gallery: Moon picture on the globe and a Moon map for orbits around the Moon.
- Earth modules rebuilt: Satellite passes, Eclipse & power with sizes, Docking, Satellite tracking,
  Collision avoidance with a close-up, Lifetime & disposal.
- Launch from the Moon: any site, any tilt, a waiting ship, and a check against the Apollo plan.
- Real missions: ten more, from ISRO, KARI, ispace, Intuitive Machines, the UAE, CNSA, ESA, JAXA, SpaceX and
  NASA with ESA and ASI. Sources in `docs/REAL_MISSIONS.md`.
- Card and menu drawings of paths come from computed results.

## Completed — 2026-12-25 (1.1.0)

- Orbit gallery: sixteen orbits around the Earth, the Moon and between them, with a tilt experiment.
- Mission replay: Apollo 11, Artemis I and II, CAPSTONE, Voyager 1 and 2, Perseverance, each compared
  with tracked paths or published numbers.
- Landing simulator: three starts, two landers, manual flight and autopilot.
- New design with five colour-coded groups, plain-language introductions, a glossary and "Go deeper".

## Completed — 2026-12-19 (1.0.0)

- Lunar landing: DOI, energy-optimal guided braking, terminal descent, altitude-error study (HAKUTO-R
  class), site Sun and Earth elevation.
- Moon mission budget: transfer + landing in one Δv and mass budget, one or two stages, closed mass loop,
  payload and margin sensitivity.
- Collision avoidance: TCA, encounter-plane Pc with Chan and Monte Carlo checks, dilution, minimum
  along-track or radial burn verified by exact propagation.
- Orbit determination: simulated range/range-rate from eight real sites, Levenberg–Marquardt batch
  least squares, residuals, covariance propagation, unmodelled J2.
- Lifetime and disposal: Vallado atmosphere, orbit-averaged drag, FCC/IADC rules, minimum disposal burn.
- Departure-date scan in Earth–Moon transfers; halo/NRHO station-keeping Monte Carlo in Earth–Moon orbits.
- New charts (encounter plane, pass timeline, residuals, mass bar, Δv waterfall) and illustrated cards.

## Completed — 2026-12-19

- Add the Earth–Moon transfer laboratory: direct and low-energy transfers to a lunar orbit in a
  four-body model, with a survey, Newton correction, LOI propellant and independent re-propagation checks.
- Remove the download block from Windows libraries so the application opens without **Unblock**.
- Add the Sun, Earth and Moon laboratory: live clock, time-lapse and any date from 1972 to 2099,
  NASA-textured globes with IAU Earth and Moon orientation, five views, phases and overhead points.
- Check the sub-solar point, lunar libration, illumination and distances against JPL Horizons, and
  lunar phase times against the almanac.
- Fill `cr3bp.py`: Earth–Moon CR3BP dynamics, libration points, transition matrix, differential
  correction, pseudo-arclength continuation, Lyapunov and halo families with NRHOs.
- Add the Earth–Moon orbits laboratory with a drift study, manifolds and a zero-velocity map.
- Check against published libration points, halo bifurcations and the 9:2 NRHO.

## Completed — 2026-12-16

- Add Venus gravity assist, low-thrust transfer, Mars arrival with aerobraking, Monte Carlo delivery,
  orbital rendezvous and eclipse/power laboratories with independent checks.
- Replace the 3D figures, charts and playback with shared components. Add speed control, scale bars,
  labels, data tables and keyboard access.
- Group twelve laboratories in the navigation and add an illustrated index.
- Accept studies that end inside a leap second.

## Completed — 2026-12-14

- Add restricted N-body coast comparison, retargeting and an Earth-gravity sensitivity experiment.
- Verify the Mars 2033 coast against a second integrator and finer ephemeris sampling.
- Check cruise separation in each native package.

- Build an editable Earth–Mars Mission Builder with a transfer-lab handoff and Mars 2033 delay rehearsal.
- Compare daily C₃ and capture budgets, including an unpowered flyby.
- Play the synchronized Mission Timeline and compare it with the earliest arrival trajectory.
- Cross-check with Gooding, DOP853, conservation laws, rocket-equation inversion and JPL Horizons.
- Extend both desktop archive checks to exercise the mission UI and arrival time.

## Next

- Join the launch from the Moon with docking, so the ship also meets the waiting ship at the right moment.
- SGP4 deep-space branch, for navigation and TV satellites in Satellite passes.
- Model finite-distance departure and encounter states before including correction reserves in the budget.
- Earth–Moon transfer that arrives on a halo orbit or NRHO instead of a circular lunar orbit.
- Refine station keeping in an ephemeris model (Sun, lunar eccentricity).
- Add an Earth-rotating atmosphere and measured solar indices to the lifetime study. Today it offers a quiet, an average and an
  active Sun.
- Turn the satellite from picture to picture inside Mission Builder, and weigh the relays of the Moon mission.
- Sequential (Kalman) orbit determination and real tracking-data import.

## Completed — 2026-09-05

- Six operational laboratories with preserved educational walkthroughs.
- Workbench home, responsive dark/light design, readable inputs, scientific references.
- Correct metric ranking, body snapshots, stale-input notices and animation reset behavior.
- TDB-consistent mission timing, valid date range, immutable ephemerides, per-cell failures.
- Stable near-singular elements, finite plane-change vectors and close-radius maneuvers.
- Independent Kepler/DOP853 propagation with error and conservation plots.
- Selectable J₂, illustrative drag and Sun/Moon perturbations with element histories.
- WGS84 ground tracks, station geometry and refined access windows.
- Ninety-five scientific/API tests, static checks and production build.
- One-step macOS startup and Docker production configuration.
- Dependency security maintenance using the retained package manager and lockfile.

## External requirement

- Choose a Python-capable server and domain to publish the complete application. No remote
  calculation service was supplied; do not publish a frontend with broken calculations.

## Later research (outside this release)

- Bundle a JPL lunar ephemeris kernel to bring the Moon's position from tens of kilometres to metres.
- Selected JPL SPK kernels and higher-fidelity ephemerides.
- Higher-degree gravity, empirical density/EOP data, perturbed ground tracks, CR3BP and operational mission validation.

## Completed — 2026-12-04

- Package the six laboratories with a portable Python runtime for macOS and Windows.
- Add native-window calculation checks and a tagged GitHub Releases workflow.
