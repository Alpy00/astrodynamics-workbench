# Trajectarium (formerly Astrodynamics Workbench) — release scope

## Product

A transparent orbital-mechanics laboratory for undergraduate students and preliminary engineering
studies, open to curious beginners. Version 1.0 contained twenty laboratories and Mission Builder. Version 2.0 has 35 modules. Their equations, units, frames,
assumptions and step-by-step educational explanations remain inspectable.

## Web version — open since 2026-12-27

The same modules without a download: exported pages and one small calculation server with limits for visitors
([docs/WEB_VERSION.md](docs/WEB_VERSION.md)), on Railway at <https://trajectarium.app>.
Formulas under **Go deeper** are drawn as mathematics.
On 2027-01-01 every calculation, formula and text was reviewed and 101 points were corrected. The site shows them.
On 2027-01-02 the 20 points of an outside error report were reproduced and corrected. The site shows them after the next publication
of both services.
Recommended next step: let a few students use it, then add ready-made first answers.

## Version 2.0 — whole missions — 2026-12-26

The reader designs a mission, changes one thing and sees on one screen which requirement breaks and why. Built in stages:

- **1.4:** [Lunar relay](docs/LUNAR_RELAY.md), [Constellations](docs/CONSTELLATIONS.md) and [three challenges](docs/CHALLENGES.md).
- **1.5:** [Atmospheric entry](docs/ATMOSPHERIC_ENTRY.md), [Asteroid deflection](docs/ASTEROID_DEFLECTION.md) and
  [Launch to orbit](docs/LAUNCH.md).
- **1.6:** [Earth observation](docs/EARTH_OBSERVATION.md), [Pointing](docs/POINTING.md),
  [Spacecraft budget](docs/SPACECRAFT_BUDGET.md) and the challenge Rescue in Orbit.
- **2.0:** [Mission Builder](docs/MISSION_BUILDER.md) with requirements, copies, a complete search, a file and a report.

Versions 1.4 to 1.6 were never published on their own.
Recommended next step: let a few students try it. Later topics are in `docs/YOL_HARITASI.md`.

## Version 1.3 — communication and real terrain — 2026-12-26

Version 1.3.0 joins the work planned as 1.2 and 1.3 in `docs/YOL_HARITASI.md`:

- Ground stations, Link budget and Launch from the Moon ([docs/EARTH_LABS.md](docs/EARTH_LABS.md),
  [docs/LUNAR_ASCENT.md](docs/LUNAR_ASCENT.md)).
- Seventeen real missions, rebuilt Earth modules, an on-board view and a guide on every page.
- Real heights on the globe and around every station, and any place as a station.

Nothing was published between 1.3.0 and 2.0.1, by the owner's decision of 2026-12-26.

## Version 1.1 — real orbits, missions and landing — 2026-12-25

Version 1.1.0 renames the project to Trajectarium and adds:

- Orbit gallery, mission replay and landing simulator
  ([docs/ORBITS_MISSIONS_AND_LANDING.md](docs/ORBITS_MISSIONS_AND_LANDING.md)).
- A new design with five groups and plain-language pages.

Recommended next steps: a three-dimensional landing approach and more flown missions.

## Version 1.0 — mission design and operations — 2026-12-19

Version 1.0.0 adds five laboratories:

- Lunar landing with altitude-error and site-light studies.
- Moon mission Δv and mass budget.
- Collision avoidance with probability of collision and burn sizing.
- Batch orbit determination from simulated station tracking.
- Orbit lifetime with FCC/IADC disposal planning.

The Earth–Moon transfer laboratory gains a departure-date scan. The CR3BP laboratory gains a station-keeping Monte
Carlo. Details are in [docs/MISSION_OPERATIONS_LABS.md](docs/MISSION_OPERATIONS_LABS.md).

Recommended next steps:

- Transfers that arrive on halo orbits or NRHOs.
- Ephemeris-model station keeping.
- A rotating atmosphere with measured solar indices.
- Sequential orbit determination.

## Earth–Moon transfers — 2026-12-19

Version 0.9.0 adds a laboratory that designs a direct transfer and a low-energy ballistic transfer to the same lunar
orbit in a model with Earth, Moon and Sun. It compares TLI and LOI burns, propellant, flight time and
sensitivity. Details are in [docs/LUNAR_TRANSFER_LAB.md](docs/LUNAR_TRANSFER_LAB.md). The Windows application now removes
the download block from its own libraries. Recommended next steps are arrival into the cislunar
orbits (halo, NRHO), a launch-window scan over several dates and halo station-keeping.

## Sun, Earth and Moon — 2026-12-19

Version 0.8.0 adds a laboratory that shows the Sun, Earth and Moon at the current instant or any time from 1972 to
2099: textured globes with IAU orientations, the Moon's phase and libration, overhead points and the
next lunar phases. Positions are checked against JPL Horizons and almanac phase times. Details are in
[docs/SUN_EARTH_MOON_LAB.md](docs/SUN_EARTH_MOON_LAB.md). A higher-accuracy lunar ephemeris (a bundled
JPL kernel) is the main refinement left.

## Cislunar laboratory — 2026-12-19

Version 0.7.0 adds the Earth–Moon orbits laboratory, which fills the reserved CR3BP module. It computes Lyapunov and halo
families about L1 and L2, including near-rectilinear halo orbits, and shows error growth, manifolds and
zero-velocity regions. Models and checks are in [docs/CISLUNAR_LAB.md](docs/CISLUNAR_LAB.md). Recommended
next steps are an Earth–Moon transfer with lunar orbit insertion, a station-keeping estimate and
ephemeris refinement.

## Advanced laboratories — 2026-12-16

Version 0.6.0 adds Venus gravity assist, low-thrust transfer, Mars arrival with aerobraking, Monte Carlo
delivery, orbital rendezvous, and eclipse/power analysis. Models and checks are in
[docs/ADVANCED_LABS.md](docs/ADVANCED_LABS.md). All laboratories now share one interactive scene, one
chart component and one playback control. Recommended next steps are solar-distance-dependent thrust,
solar pressure in the delivery study, and feeding its correction budget into Mission Builder reserves.

## Multi-body cruise — 2026-12-14

Mission Builder now compares the original solar coast with restricted N-body propagation
and a retargeted arc. It includes an Earth-gravity sensitivity check, selectable exclusion
intervals, an independent numerical regression and native desktop coverage. A recommended
next step is to model finite-distance departure and encounter states before relating the
experimental corrections to spacecraft reserves.

## Mission planning — 2026-12-14

Mission Builder combines a circular Earth parking orbit, a launcher C₃ limit and a spacecraft
mass and propulsion model with a daily Mars arrival window. Mission Timeline plays the selected
trajectory. The Mars 2033 rehearsal compares an on-time and delayed launch. The original transfer
laboratory can seed a custom plan. The [scientific review](docs/SCIENTIFIC_REVIEW.md#mars-2033-rehearsal)
documents the two-body scope and cross-checks. The budget model currently excludes reserves.

## Completed laboratories

1. **Orbital elements.** Bidirectional Cartesian/classical conversion, two-body invariants,
   circular/equatorial singular conventions, open conics, real-scale body sphere, interactive
   3D geometry and geometric playback. Sun, Moon, eight planets and custom μ/radius presets.
2. **Earth–Mars transfers.** UTC departure/TOF grids, consistent TDB dynamics, built-in approximate
   ephemerides, zero-revolution Lambert, departure C3/v∞ and arrival v∞, porkchop controls,
   metric-specific ranking, selected trajectories and time-based transfer animation.
3. **Maneuver analysis.** Circular Hohmann/bi-elliptic transfers, finite plane changes, combined
   plane-change optimization, burn direction conventions, Δv/coast-time comparisons and geometry.

4. **Orbit propagation.** Independent elliptic Kepler reference, DOP853 integration, relative
   tolerance control, physical-time playback and energy/angular-momentum diagnostics.
5. **Perturbations.** Selectable J₂, illustrative co-rotating exponential drag, approximate
   Sun/Moon tidal gravity, osculating element histories and average nodal precession comparison.
6. **Satellite passes.** SGP4 with public orbit data, passes over a chosen place and whether they can be
   seen by eye. The earlier ground-track and access calculation stays in the API.
   **Ground stations.** Joint contact of up to six stations, the longest silence, what each station adds and a
   world map of the best place for one more. First module of the communication release planned in
   `docs/YOL_HARITASI.md`.
   **Link budget.** Signal margin along every pass, the data that arrives, and the dish, power or speed that uses the
   passes best. Hills, rain, antenna direction and channel width can be switched on. The Earth and the land around each station are shown with their real heights, and any place can be a station. This completes the modules of that release.
7. **Venus gravity assist.** Two Lambert legs, powered flyby, comparison with the best direct flight of up to 900 days.
8. **Low-thrust transfer.** Sims-Flanagan optimization with thrust, mass and launch-speed limits.
9. **Mars arrival.** B-plane targets, hyperbolic approach and orbit-by-orbit aerobraking.
10. **Delivery accuracy.** Seeded Monte Carlo delivery through two trajectory corrections.
11. **Docking.** From a lower orbit to the port in four phases, with an engine-failure check for each.
12. **Eclipse and power.** Conical shadow, battery balance, smallest panel and battery, and a yearly survey.
13. **Earth–Moon orbits.** CR3BP halo, NRHO and Lyapunov families, error growth, manifolds and station keeping.
14. **Sun, Earth and Moon.** Live or any-date geometry with IAU orientations, phases and overhead points.
15. **Earth–Moon transfers.** Direct and low-energy transfers in a four-body model, with a departure-date scan.
16. **Lunar landing.** DOI, guided braking, terminal descent, altitude-error study and site light.
17. **Moon mission budget.** Transfer and landing joined into a staged Δv and mass budget.
18. **Collision avoidance.** Encounter-plane probability of collision, dilution and minimum avoidance burn.
19. **Satellite tracking.** Simulated station tracking and batch least squares, with the uncertainty over time.
20. **Lifetime and disposal.** Orbit-averaged drag decay, FCC/IADC compliance and disposal burn.
21. **Orbit gallery.** Sixteen special orbits around the Earth, the Moon and between them.
22. **Mission replay.** Seventeen real missions, compared with tracked paths or published numbers.
23. **Landing simulator.** Manual flight or autopilot from three starts with two landers.
24. **Launch from the Moon.** Guided climb from any site to a round orbit, with launch windows for a waiting ship.
25. **Lunar relay.** Contact between a team on the Moon and the Earth through relays, the cause of every silence, and
    what is left after one breakdown.
26. **Constellations.** Every arrangement of the same satellites, the longest silence at one place and everywhere, and
    arrangements in which two satellites would meet.
27. **Challenges.** Connect the Moon, Save the Mars mission, Land near Shackleton and Rescue in Orbit, judged by the
    scientific core.
28. **Atmospheric entry.** Three flights through the standard air, load, heat and the corridor of safe angles.
29. **Asteroid deflection.** A push on an invented asteroid, its passage and the best time to push.
30. **Launch to orbit.** One rocket with two leans, the losses of speed and the orbit that is reached.
31. **Earth observation.** Chances for a picture, its detail, the memory and the way to the ground.
32. **Pointing.** Turns with reaction wheels, settling, full wheels and missed pictures.
33. **Spacecraft budget.** Mass and power of a satellite whose parts depend on each other.
34. **Mission Builder.** Two missions with requirements, margins, reasons, a search, a file and a report, next to the Mars mission.

Recommended next steps: join the launch from the Moon with docking, and add the deep-space branch of SGP4.

## Completed release work — 2026-09-05

- Direct working-surface home, graphite/lime design, light mode, readable responsive controls.
- Consistent body snapshots, stale-input notices, result-driven animations and ranking.
- Scientific boundary and precision corrections documented in docs/SCIENTIFIC_REVIEW.md.
- Ninety-five scientific/API tests, including the unchanged 2033 full-grid reference.
- ESLint, TypeScript, production build and dependency audit.
- Same-origin runtime calculation proxy, one-step macOS launcher and Docker production recipe.
- No invented portfolio entries or unavailable tool cards.

## Deployment requirement

The complete release runs locally. The web version uses Railway for the static pages and for one Python container. The workflow
*Web version* builds and runs the same container on GitHub.

## Later research — outside the current release

Selected JPL SPK kernels, higher-degree gravity, empirical atmospheric density, measured Earth
orientation, perturbed ground tracks, multi-revolution and multi-flyby searches, rendezvous
navigation and ephemeris refinement of CR3BP orbits. Each requires its own scientific contract and validation.

## Desktop distribution — 2026-12-04

The desktop release targets Apple Silicon macOS and x64 Windows. Its archives include the runtime, offline data and all laboratories. GitHub Actions checks the two native applications before publishing versioned downloads. Hosted web deployment is a separate future decision.
