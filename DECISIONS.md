# Architecture decision log

## 2027-01-02 — What a study of limited length can prove

An outside report named 20 errors. All were reproduced and corrected. These change a convention:

- **A result cut off by the end of a study is a lower bound.** It can break an upper limit and reach a lower one, but it never
  confirms an upper limit. Such a requirement "could not be evaluated", and the design does not work. This holds for the wait for a
  picture, its way to the ground, and the silences of the Moon relays.
- **Pictures on board at the end of the 30 days are followed up to day 60.** Leaving them out made a full memory look fast.
- **The lunar engine never burns below its minimum throttle,** also in the last metres. A lander that is too light for it gets an
  explanation instead of a landing.
- **Wheel limits hold at every control step,** with the one step of delay counted in. No tolerance is needed any more.
- **Thin ellipses are drawn from energy and angular momentum,** because one minus the eccentricity loses all its digits there.
- **The fastest download is 100,000 Mbit/s in every part of a mission.** The mass uses the transmitter that the reader chose, and not
  the one that the data would need.
- **A mission file is complete or not written.** Empty inputs are named instead.
- **Leaving a challenge takes only `challenge` out of the address.** The rest of the address and everything typed stay.
- **Solid areas with text have their own colours** (`--solid-1` to `--solid-3`, `--on-solid`), with a contrast of at least 4.5 to 1.

## 2027-01-01 — A review of every calculation, and what it changed

All code, formulas and texts were read again, and the results were compared with separate calculations. 101 points were found and
corrected. These change a convention or a structure:

- **Best answers are searched from several places.** The Venus route, the lunar landing and the launch used to improve one starting
  point and could stop in a side valley. They now improve several that lie apart. The Venus dates and costs changed.
- **Apollo 11** now brakes before its lowest point over the Moon, as in 1969. The injection speed changes by 1.0 m/s instead of 4.9.
- **Collision probability** is summed in strips, each of them exact. The old rings gave wrong numbers when the position errors were
  much smaller than the satellites.
- **A launch has four endings:** orbit, low orbit, falls back, crashed. A lowest point between 100 km and the safe height goes round
  at least once, so it is no crash.
- **Entry angles** name what lies beyond the steep end: too much load, a skip, or nothing that was tried.
- **The three curves of solar activity** are fixed levels. They no longer grow with the level that the reader chose.
- **Trials that lose the orbit** do not enter the average cost of station keeping.
- **The near side of the Moon faces the Earth** in every drawing, also where the Earth stands on the left.
- **Waiting below a station costs fuel.** Behind it, waiting is free.
- **The air table above 86 km stays.** It agrees with the gas law within 1%. No independent original table could be read, and the
  effect on an entry is too small to see.
- **Every error gets an answer that the page can show.** An unexpected one is logged and answered with 500 and a sentence. Numbers that
  are not finite or far too large get 422.
- **One visitor may have six calculations waiting,** and calculations that run together share the time they are charged.
- **Ready examples are tested.** `frontend/scripts/page-requests.cjs` collects the request of every example, they are stored in
  `backend/tests/data/page_requests.json`, and a test sends them all. One broken example had gone unnoticed.

## 2026-12-27 — Formulas are drawn as mathematics

- **Why:** Formulas typed as text, such as `√(μ(2/r − 1/a))`, are hard to read. Fractions, roots and vectors need their usual
  shape.
- **How:** KaTeX 0.19.1 (MIT) draws every formula while the page is built. No maths code reaches the reader, only the drawn
  formula, its fonts and MathML for screen readers. The fonts are part of the application, so it works without a connection.
- **Mistakes stop the build:** An unknown command or a stray character is an error, never a broken formula on the page.
- **One style:** Vectors are bold italic, matrices bold upright, words upright. The symbols in the sentences and in the list
  below look the same as in the formula.
- **Corrected on the way:** The launch equation is now a sum of vectors, `m dv/dt = T + D + m g`, because the old line with minus
  signs held only for a vertical flight. The lowest point after launch is written `a(1 − e)`, because `p` is the pressure on that
  page. The end of an orbit's life compares a height, not a radius, with 120 km. No calculation changed.

## 2026-12-27 — A web version: ready-made pages, one small calculation server, no accounts

- **Two parts:** The pages are exported and served as files. Only calculations need a server. The pages stay reachable when the
  server sleeps, and no second process has to run.
- **Direct requests:** The browser asks the calculation server itself. The same-origin proxy stays for local use.
- **Fair use by calculation time, not by number of requests:** A landing sends many tiny requests and a date scan sends one heavy
  request. Time is what the server runs out of.
- **No accounts and nothing stored:** Addresses and answers are only in memory. No visitor statistics. The page says so.
- **Off by default:** `PUBLIC_SERVICE` is unset for the desktop application and for a local start. They behave as before.
- **Host:** Railway, chosen by the owner, without a card: first the trial, then the free plan. So no bill can follow, and the
  server stops when the use is spent. Its settings are described in words, because its configuration files are being retired.
  Nothing in the code depends on Railway.
- **Allowance after the first day:** 120 seconds instead of 60, because opening every module once takes about 90 seconds there.
  Remembered answers cost almost nothing, so a used-up allowance does not hold them back.
- **Name:** The owner keeps *Trajectarium* and adds the line *A spaceflight workbench* under it. It says what the site is and
  recalls the old name.

## 2026-12-26 — Mission Builder: requirements, three states, and a mission in the reader's own file

- **Saving:** A mission is saved to a file on the reader's own computer and opened from there. No accounts, no database, nothing
  kept in the browser and nothing on the server. This is the recorded decision that the repository rules ask for.
- **What the file holds:** Goals, place, every design with its inputs, and its results. Units are in the names. The version is
  a whole number. A newer version, another kind of file or a broken one is refused with a reason. Nothing is guessed.
- **Results are checked, not trusted:** After opening, the page calculates again and says whether the numbers agree.
- **Three states:** Met, not met, could not be evaluated. The third one never counts as met. A missing number must look
  different from a bad one, because the reader has to do something else about it.
- **One failure stays local:** If one calculation fails, only the requirements that need it stay open.
- **Outdated numbers stay visible, but marked:** They are useful for comparing. They no longer count, and the report waits.
- **Reasons come from the core:** The chain from an input to a requirement is part of the answer. The browser only shows which
  numbers on it changed.
- **"Find the best" is a complete search of a small range.** The order is fixed and written on the page: most requirements met,
  then the lightest satellite or the fewest relays. The page says "the best one tried". Methods such as NSGA-II wait for a problem
  that needs them.
- **Goals are examples:** The ready goals were chosen so that the ready design meets them and one change breaks them. The page and
  the documents say that they belong to no real mission.
- **The Mars mission keeps its own screen.** Its question is a date, not a list of requirements.
- **Report:** A page of the browser, printed or saved as PDF by the browser. No PDF library.
- **Desktop window:** Downloads are allowed there, because the window otherwise refuses to save a file.

## 2026-12-26 — The satellite itself: a sixth group, sourced estimates and one store

- **Sixth group:** Earth observation, Pointing, Eclipse and power, Link budget, Spacecraft budget and Mission Builder form *The
  satellite itself*. The group *Around the Earth* would have grown past eleven modules otherwise. Addresses stay the same.
- **One store:** `store.py` serves the memory of a camera and the battery of a station. The books always close.
- **No invented masses:** Every number of the budget is marked as input, rule of thumb or computed. A rule of thumb comes from a
  published part and is checked with another part that was not used for it. Shares without a source are inputs.
- **A budget that does not settle has no result.** The page shows the gap instead of a wrong satellite.
- **Margins once:** One margin on the dry mass and one on the power. No hidden margins inside the parts.
- **Pictures:** Clouds are left out and named. They decide whether many real pictures are of use, but need weather data.
- **Pointing:** The planner skips pictures that it cannot reach. A late picture would only show the wrong place.
- **Rescue in Orbit:** The breakdown is invented and says so. Battery and flight share one clock, and the limits follow the rule for
  challenges: a search proves that it can be won and that the easy answers fail.

## 2026-12-26 — Flight experiments: one air, published flights as checks, invented asteroid

- **One air:** Entry and launch use the U.S. Standard Atmosphere 1976 from `air.py`. The older exponential table stays in the
  lifetime module, which needs heights far above 150 km.
- **Checked with real flights:** Entry with Stardust, deflection with DART, launch with the first stage of Apollo 11. The tolerance is
  written next to every check, because weather and unpublished data limit the match.
- **The asteroid is invented.** A real name next to an impact date could be mistaken for a forecast.
- **The rocket is called an education rocket.** Its masses are the published ones of a real rocket, but its simple path is not.
- **Steering in the launch:** One lean and then a gravity turn. This keeps the lesson visible. The page says that only a narrow range of
  leans works and that real rockets correct their path.
- **Entry:** Upward lift only, no rolling. The corridor for a steered capsule shows what is missing.

## 2026-12-26 — Challenges: judged by the core, limits only after a proof, nothing published before 2.0

- **Who judges:** The scientific core checks the rules and decides every condition. The browser only shows the verdict, so a
  page can never disagree with the calculation.
- **Limits:** A limit is set only after a search has shown that it can be met and that the easy answers fail. The searches are
  tests. The limits are called rules of a game, not requirements of a mission.
- **Connect the Moon:** At least 99% contact after the worst breakdown, no silence over one hour, at most six parts. With three
  relays and three well-placed stations it can be met. Two of either cannot.
- **Save the Mars mission:** 30 days late, C₃ of at most 12 km²/s², 1,800 kg at launch and 680 kg of spacecraft. Seven arrival
  days work. The planned day and the day with the least launch energy do not.
- **Land near Shackleton:** The reader chooses the day and the side. The Earth's centre must stay 1° above the horizon of a
  round Moon, with the dip of the horizon. The last 500 m are flown by hand; the autopilot may do the rest.
- **Solutions:** Every challenge can show one. The page then does not count it as a success of the reader.
- **Nothing stored:** Tries stay in memory. Scores that survive a visit would need the decision on saving planned for 2.0.
- **Publishing:** By the owner's decision, nothing is pushed or released before 2.0. Versions 1.4 to 1.6 stay names for stages
  of the work.

## 2026-12-26 — Constellations: one pattern, every arrangement, and a warning when satellites meet

- **Walker patterns only:** Equal circles, evenly spaced planes and one shift. Three whole numbers then describe a group, and
  all arrangements of the same satellites can be tried. Mixed heights and elliptical orbits are left out and named.
- **The shift is the main topic:** The comparison keeps height, tilt, place and the number of satellites, so a better result
  never comes from more hardware. The page starts with a bad shift, because changing one number then shows the point.
- **Never recommend a meeting:** In almost half of the arrangements of twelve satellites two of them pass through one point at
  the same time. Below 50 km counts as meeting. Such dots stay visible, but no button leads to them.
- **Two levels of precision:** The chosen place is solved to 0.01 s with `windows_above`. The comparison and the map use
  samples with interpolated crossings, good to about a second, which keeps 72 satellites over three days near five seconds.
- **Limits:** 72 satellites and three days. More would slow the answer without a new idea.
- **Two-body orbits:** The bulge of the Earth turns all planes alike, so it does not change the pattern.
- **Satellites behind the Earth are not drawn here:** Elsewhere they show as faint dots. With 66 satellites these dots
  looked like satellites in front, so a mover can switch them off.
- **Not included:** Walker's and Ballard's tables could not be read from the source, so they are not claimed as checks.

## 2026-12-26 — Lunar relay: simple relays, one cause for each silence

- **What a relay can do:** It passes a signal on at once. No links between relays and no stored data, because the question is
  whether the team can talk, not whether data arrives in the end. A relay that sees only the team and one that sees only
  the Earth therefore give no contact.
- **One cause per moment:** Check the path in its order: relay up, relay close enough, Moon out of the way, station looking.
  The first "no" is the cause. The parts then add up to the whole silence, and the reader sees what to change.
- **Breakdowns:** Return all combinations of relays, up to 64. Search the least contact and the longest silence separately.
  The others keep their places after a breakdown.
- **Axes:** Keep the scene axes still and tied to the Moon's path at the start. Measure the tilt from that path, because
  frozen lunar orbits are described this way. The page and the frame note say so.
- **Forces:** Point-mass Moon and Earth. Over 28 days this reproduces the published gaps of Lunar Pathfinder to 0.1 hours on
  average, so the Sun and the lumpy gravity of the Moon are left out and named.
- **Radio check is optional:** Without it, being in view is enough. The usual values are the guaranteed ones from SSTL's
  guide and give lower speeds than SSTL's own examples. The page says so.
- **Not included:** Saved challenges such as "Connect the Moon" wait for the mission frame of 1.4.

## 2026-12-26 — Real heights on the globe and around a station, and any place as a station

- **One source:** Take all heights from Terrain Tiles, as the hills of Link budget do. What the reader sees and what the
  calculation uses then agree, and the picture at the dish shows both lines.
- **Mountains are drawn higher by default:** Everest is 0.14% of the Earth's radius, so a globe that is true to scale looks
  smooth. The default is up to 12 times higher, less when the camera is close. The scene says so and offers "True to scale".
  Shading always makes slopes 14 times steeper, also at true scale, because it is what makes mountains visible.
- **The land around a station is true to scale:** There the height decides whether the satellite is hidden, so nothing is
  stretched.
- **Sea:** The map holds the sea floor and does not say what is water. Points below sea level count as sea, except in seven
  named dry basins and in polders, where shallow points outnumber the deep ones. This is a rule for the picture only.
- **Size:** 1.3 MB for the globe and 1.1 MB for 57 towns. Both ship with the program, so listed towns stay offline.
- **McMurdo:** The map has no heights there. The page says so instead of showing an empty square.
- **Own places:** Two visible buttons replace one entry at the end of a long list. The globe for choosing is shaded but not
  raised, so a click finds the place under the pointer. Coordinates are read on the computer; no search service is asked.
- **Download only on request:** Land around an own place loads only when the hills are on, as decided for the skyline.

## 2026-12-26 — Link budget: hills, rain, antenna direction and channel width as switches

- **Off by default:** The simple link stays the first thing a reader sees, and its results do not change. Each switch adds
  one effect, and a list shows what every one of them costs, in a fixed order.
- **Hills:** Use Terrain Tiles, an open height map that needs no key. Bundle the skylines of all listed towns (92 kB), so
  the module works offline. Read tiles at run time only for other places, only when the hills are on, and say so.
- **Privacy:** The request names map squares, which show the area. It carries no exact coordinates and no user data.
- **No new dependency:** Read the PNG tiles with 60 lines of our own, tested against every PNG filter.
- **Limits of the map:** Leave out the nearest 500 m. Tall buildings and forests can look like hills, as in Tokyo and
  Sydney, and the page says so. Points deeper than 160 m below the sea count as sea level, except at the Dead Sea.
- **Hidden time is not contact:** Contact time counts only while the satellite stands above the hills.
- **Rain:** Use ITU-R P.838-3 and the path of P.618-13 for one chosen rain rate. The method describes the heaviest rain of a
  year, not one shower, so this is an example and not a forecast. Rain also adds noise.
- **Rain height:** Take it from the latitude (P.839-2). The newer map of P.839-4 would add a large file for a small gain.
- **Satellite antenna:** Follow the station or look straight down. The shape is that of ITU-R S.672, with a beam width that
  follows from the gain. The rule was made for large satellites, so it is a rough picture for small antennas.
- **Channel:** When the wanted speed does not fit, send at the highest speed that fits and say so, instead of an error.
  Codings are those of DVB-S2 with their ideal Es/N₀. This replaces the earlier choice to have no input for coding.
- **Ground stations stays simple:** Hills are not part of that module yet.

## 2026-12-26 — Link budget: data counts only while the signal is strong enough

- **Main number:** Lead with the share of the time in view that brings data. Contact time alone hides that most of a
  pass is far away, where the signal is weakest.
- **Margin first:** Count data only while the wanted margin is left, not merely while a bit can be read. Solve for those
  moments with the same root search as the passes, so no result depends on a time step.
- **Useful data rate:** The rate and the needed Eb/N₀ both refer to useful bits. Coding is part of the needed Eb/N₀ and has
  no input of its own.
- **Air:** Use zenith loss / sin(elevation) and refuse angles below 5°, where that rule fails. Rain is left out and
  belongs to the margin.
- **One radio for all stations:** Keep the inputs few. Separate dishes can come with the constellation work.
- **Frequency:** With a fixed gain in space and a fixed dish on the ground, frequency cancels out. The page says so
  instead of suggesting that a higher frequency is better.
- **Published check:** Compare with the Voyager 2 table of JPL instead of only with our own arithmetic.
- **Comparison with the last run:** `Lab` keeps one earlier result in memory. Nothing is stored on disk or sent.
- **Shared station parts:** Move the picker and strips into `components/stations.tsx`, now that two modules use them.

## 2026-12-26 — Ground stations: joint contact windows and the longest silence

- **Main number:** Lead with the longest silence, not with total contact time. Total time grows with every station,
  even with one next door. The longest silence shows whether a station stands in a useful place.
- **Edges of the study:** Count the time before the first and after the last contact as silence. Mark such a gap as
  open, because it may be longer in reality. Of equally long gaps the earliest is reported.
- **Shared time windows:** Put joining, overlap and gaps in `windows.py`, without any orbit knowledge, so later
  modules can use the same tested functions.
- **All combinations in one answer:** Return the result for every choice of the stations, at most 64. A station can
  then be switched off at once, and the frontend does no science.
- **One pass search:** Reuse `find_access_windows`. One station gives the same passes as the older endpoint.
- **Map for one more station:** Sample every 30 s on 5° cells. This is quick and known to about one step. The exact
  search runs again once a place is chosen.
- **View from space:** Use the Earth-fixed axes of the start time, held still, so the Earth visibly turns below the orbit.
- **Left out:** Signal strength, weather, hills and sharing one antenna between satellites. Signal strength belongs to
  the planned link-budget module.

## 2026-12-26 — Fair Venus comparison, on-board view, guide and truer pictures of the Earth

- **Venus gravity assist:** Search direct flights of 120 to 900 days instead of stopping at 420. The old limit forced
  the direct flight on the same date onto a very fast path, so the page claimed a saving of 24.2 km/s that was not
  real. The headline now compares with the best direct flight in the window. The same-date flight and the speed
  gained at Venus are separate results.
- **On-board view:** Reuse the API samples of each path and add only a camera. Leave it out where a scene is not to
  scale. Docking keeps its own window view.
- **Centre-to-centre paths:** Interplanetary paths pass through a planet's centre in the model. The on-board camera
  stops beside the planet and says so, instead of showing the inside of a globe.
- **Guide:** Explain each page beside the page, and point at the real controls. Text lives in one file, so a module
  change needs one matching edit.
- **Drawings:** Small globes come from real coastlines and the traced dark plains of the Moon, not from invented shapes.
- **Home page:** Use the Apollo 17 crew's photograph AS17-148-22727 (NASA) with a visible credit instead of a flat map.
- **Earth map:** Add the 5400×2700 Blue Marble Next Generation picture of July 2004 for close views. It is 2 MB, so it
  loads only when needed. The desktop package carries it.

## 2026-12-25 — Better views, useful Earth modules, lunar launch and more missions

- **Camera:** One shared control for every 3D view. The wheel zooms only when the gesture starts on the view, so the
  page never gets stuck. Panels fill the width, float their text over the picture and can fill the screen.
- **Earth modules:** Rebuild them around a question a user has. Ground tracks becomes **Satellite passes**,
  Rendezvous becomes **Docking** and Orbit determination becomes **Satellite tracking**. Page addresses stay the
  same, so old links work. The old API routes stay.
- **Live orbit data:** Allow one internet request, to CelesTrak, because passes of a real satellite cannot be computed
  from old data. It lives in the API layer, not in the scientific package. Every other module still works offline,
  and so does a satellite described by the user.
- **SGP4:** Implement the near-Earth branch in the project instead of adding a dependency, and test it against the
  published case. Public mean elements must be used with SGP4 only.
- **Lunar launch:** Use linear-tangent steering solved for five numbers, tested against the Apollo plan in
  NASA TN D-6846. The default plane is the one closest to the wanted tilt that contains the site.
- **Missions:** Grow from seven to seventeen, with a source for each fact. Missions without a public tracking
  file are solved from published numbers, and the page says so and shows the difference. Tianwen-1's path in
  Horizons is unofficial and labelled as such.
- **Tracking gaps:** Artemis I and II continue from their last tracked point to the air by calculation alone.
- **Moon map:** Replace the 1280×640 map with 4096×2048 and 2048×1024 versions of the same NASA CGI Moon Kit
  map. The contrast is raised for display; colours are not measurements.
- **Drawings:** Pictures of paths on cards come from computed results, so they cannot be wrong by hand.
- **Dependency:** `certifi` supplies certificates for the CelesTrak request inside the desktop package.

## 2026-12-19 — Version 1.0: mission design and operations laboratories

- **Decision:** Add lunar landing, Moon mission budget, collision avoidance, orbit determination, and
  lifetime and disposal laboratories. Add a departure scan to the transfer lab and a station-keeping
  study to the CR3BP lab. Release them as 1.0.0.
- **Conventions:**
  - The landing frame is Moon-centred inertial in the descent plane. The Moon is a non-rotating
    sphere. Altitude errors are a constant bias seen only by guidance.
  - Conjunctions use RTN 1σ inputs. Pc is the 2-D Gaussian over the combined hard-body circle on the
    plane normal to the relative velocity. Avoidance burns are rounded up to 0.1 mm/s.
  - Orbit determination keeps the Earth labs' mean-of-epoch axes and IAU 2006/2000A station rotation.
    Tracking data are simulated with a seeded Gaussian and always labelled as simulated.
  - Lifetime uses the Vallado (2013) exponential table times one activity factor. Re-entry is a
    perigee below 120 km. The reported years are Julian years of 365.25 days.
  - Station keeping is Floquet-mode targeting once per revolution at the x–z plane crossing, in CR3BP
    non-dimensional units, with km, cm/s and days at the boundary.
  - The mission budget's stage inert mass is a fixed dry mass plus a tank fraction of the propellant.
    The launcher capacity is a user input, never a vehicle's published performance.
- **Reason:** These are the routine tasks of a mission analyst and flight-dynamics engineer. Each
  reuses validated pieces (Kepler STM, CR3BP monodromy, four-body transfer, station rotation).
- **Consequences:**
  - The transfer scan and the mission budget run several full solves, from 3 to 25 s, and are
    cached.
  - A failed scan date or Monte Carlo trial is reported and does not stop the study.
  - The desktop archive check now expects twenty laboratory pages.
  - Details are in [docs/MISSION_OPERATIONS_LABS.md](docs/MISSION_OPERATIONS_LABS.md).

## 2026-12-19 — Design Earth–Moon transfers in a geocentric four-body model

- **Decision:** Add `lunar_transfer.py` behind one thin route. It designs direct and low-energy transfers in a
  model of Earth, Moon and Sun as point masses, using the real Moon and Sun from Astropy's built-in ephemeris.
- **Conventions:** Geocentric ICRS-parallel axes, km, km/s, TDB seconds after TLI. Parking-orbit node and
  inclination refer to Earth's true equator and equinox of date (`erfa.pnm06a`); lunar-orbit
  inclination refers to the Moon's IAU pole. Both burns are impulsive; TLI is tangential at perigee
  and LOI circularises at perilune. Lunar inclination is limited to 10–170° because the problem is not
  smooth near the lunar equator.
- **Reason:** The CR3BP cannot show the Sun's tide, which is what makes a low-energy transfer cheap. A
  real-ephemeris model keeps both routes comparable for the same date.
- **Consequences:** A low-energy design takes 8–18 s, so results are cached (`lru_cache`, 16 entries) and the page
  shows the direct result first. The returned design is the cheapest of the solutions found, not a global optimum.
  Details are in [docs/LUNAR_TRANSFER_LAB.md](docs/LUNAR_TRANSFER_LAB.md).

## 2026-12-19 — Remove the download block from Windows libraries at start-up

- **Decision:** Before importing pywebview, `desktop/workbench_desktop.py` deletes the `Zone.Identifier` stream
  from the DLLs of `webview`, `pythonnet` and `clr_loader` inside the packaged application.
- **Reason:** .NET refuses to load an assembly that Windows marks as downloaded, so a zip unpacked
  without **Unblock** could not open its window.
- **Consequences:** Only those three packages inside the application folder are touched. A failure to delete a
  stream is ignored and the old error appears as before.

## 2026-12-19 — Add an Earth–Moon CR3BP laboratory in non-dimensional units

- **Decision:** Implement the circular restricted three-body problem in `cr3bp.py` and the laboratory
  analysis in `cislunar.py`, behind one thin route.
- **Convention change:** The CR3BP core integrates in non-dimensional units (L = 384,400 km,
  T* = sqrt(L³ / (GM_Earth + GM_Moon)), μ from the project's GM values). This is an exception to the
  km/s/s internal convention. `to_km`, `to_km_s`, `to_days` and `from_days` are the only conversions.
  The API returns Moon-centred Earth–Moon rotating axes in km, km/s and days.
- **Reason:** Non-dimensional units keep the state near order one, which suits the 1e-12 tolerances,
  the transition matrix and comparison with published CR3BP values.
- **Conventions:** Northern and southern halos are named by the sign of z where the orbit is farthest
  from the Moon. Families stop 250 km above the surface, where the closest approach grows again, or
  after 70 members. Stability index ν = (|λ|max + 1/|λ|max) / 2.
- **Consequences:** Families are computed on demand and kept in bounded `lru_cache` caches, so the
  first request for a family takes 5–12 s. The circular model ignores the Sun and lunar eccentricity;
  ephemeris refinement is future work. Details are in [docs/CISLUNAR_LAB.md](docs/CISLUNAR_LAB.md).

## 2026-12-16 — Add six laboratories as independent scientific modules

- **Decision:** Put gravity assist, low thrust, Mars arrival, delivery dispersion, rendezvous and
  eclipse/power in separate modules behind one thin route file. Share a batch universal-variable
  propagator and its transition matrix in `kepler.py`.
- **Reason:** Each model has its own assumptions and tests. Open and closed conics need one propagator
  because the optimizer and the Monte Carlo study cross between them.
- **Conventions:** B-plane T is parallel to Mars's equator and `R = S × T`. Rendezvous axes are radial,
  along-track and orbit-normal. The low-thrust result is declared a local optimum.
- **Consequences:** Clohessy-Wiltshire is only a first guess. The flown approach and its clearances use
  exact two-body motion, because the linear error can exceed a keep-out radius. Details are in
  [docs/ADVANCED_LABS.md](docs/ADVANCED_LABS.md).

## 2026-12-16 — Replace 3D Plotly figures with one canvas scene

- **Decision:** Draw every orbit with `space-scene.tsx`, every line chart with `line-chart.tsx` and every
  animation with `playback.tsx`. Keep Plotly only for the porkchop heatmap.
- **Reason:** One scene gives the same labels, scale bar, controls and keyboard access everywhere, and
  motion interpolates between samples at display refresh rate.
- **Alternatives considered:** Restyling Plotly; adding a 3D engine dependency.
- **Consequences:** The view is orthographic and draws API samples only. It performs no propagation. The
  Earth map is drawn from the existing Natural Earth coastline and is not turned to the time of day.

## 2026-12-16 — Accept studies that end inside a leap second

- **Decision:** Check the study year from Astropy's UTC fields instead of a Python `datetime`.
- **Reason:** `datetime` cannot represent second 60, so a valid 24-hour study ending at
  2016-12-31T23:59:60 returned a server error.

## 2026-12-14 — Compare restricted N-body dynamics on an interior coast

For v0.5.0, keep the same solar parameter, Astropy ephemerides, Lambert branch and
UTC-to-TDB treatment as the original mission. The planet-centre endpoints are singular
for point-mass perturbations. Use two interior checkpoints at equal offsets of 5 or 10
TDB days. These offsets are sensitivity choices, independent of any sphere of influence.

Use prescribed moving bodies and a massless spacecraft. Include the Sun's acceleration
in the relative equations. Use a separate shooting calculation for the ideal two-impulse
comparison. The original C₃ and capture budgets remain unchanged because this experiment
does not solve the departure and arrival hyperbolas. See the [checks and limitations](docs/SCIENTIFIC_REVIEW.md#restricted-n-body-cruise).

## 2026-12-14 — Separate launcher and spacecraft budgets in Mission Builder

Model a single Earth departure with a daily Mars arrival window. Use the established zero-revolution
Lambert branch, Sun-centred ICRS-parallel frame and TDB clock. Keep all states and budget arithmetic
in the scientific package. The timeline displays a sequence of co-timed samples, with UTC labels
rounded to the nearest second and exact UTC midnights for the ephemeris endpoints.

The user specifies a C₃ capability for the injected mass. A separate launch stage supplies the ideal
Earth departure impulse. Only a tangential circular capture consumes spacecraft propellant. A flyby
ends at encounter without modelling deflection. Keep the existing Earth equatorial radius and
gravitational parameter, and use the Mars mean radius and NAIF BODY499 value. Use two unrounded
budget inequalities. An over-limit trajectory remains available for comparison. The [scientific
review](docs/SCIENTIFIC_REVIEW.md#mars-2033-rehearsal) records equations, limits and the independent
ephemeris comparison. The rehearsal is an example with editable inputs and no saved user state.

## 2026-07-11 — Separate scientific core from FastAPI

- **Decision:** Put all numerical work in `backend/src/astrodynamics`; keep routes thin.
- **Reason:** Calculations must be independently testable and reusable outside HTTP.
- **Alternatives considered:** Equations in route services; a separate repository/package.
- **Consequences:** More explicit mapping at the API boundary; stable scientific ownership.

## 2026-07-11 — Use Astropy built-in ephemeris for the first milestone

- **Decision:** Use deterministic offline built-in states and expose the ephemeris in diagnostics.
- **Reason:** Local and Docker development require no kernel download or license/availability step.
- **Alternatives considered:** JPL DE432s/DE440s through jplephem; approximate mean elements.
- **Consequences:** Adequate preliminary fidelity and a matching 2033 reference; lower fidelity than
  selected JPL kernels, documented in the methodology.

## 2026-07-11 — Define the heliocentric frame by state subtraction

- **Decision:** Subtract the Sun barycentric ICRS state from planet barycentric ICRS states at the
  same TDB instant; retain ICRS-parallel axes.
- **Reason:** The origin and axes are unambiguous and all endpoint vectors share one frame.
- **Alternatives considered:** Ecliptic J2000 rotation; Astropy HeliocentricMeanEcliptic transforms.
- **Consequences:** Plots are not in the ecliptic plane by definition; every response documents axes.

## 2026-07-11 — Use lamberthub Izzo 2015, M=0 prograde low path

- **Decision:** Wrap a single named branch behind a domain-specific function.
- **Reason:** It matches the initial scope and gives a maintained solver without equations in routes.
- **Alternatives considered:** Custom universal-variable Lambert solver; Gooding 1990.
- **Consequences:** Branch selection is fixed but easy to extend; lamberthub is pinned to 1.0.0.

## 2026-07-11 — Return trajectory arrays instead of rendered video

- **Decision:** Recompute one selected candidate, return sampled planet/spacecraft positions, and
  animate markers in Plotly.
- **Reason:** Browser rendering is interactive, cheap to replay, and avoids server video jobs.
- **Alternatives considered:** Pre-rendered MP4/GIF; returning every trajectory in the grid response.
- **Consequences:** Selection makes a small second request; no media storage is required.

## 2026-07-11 — Bound synchronous grids at 10,000 cells

- **Decision:** Reject larger requests in domain validation.
- **Reason:** Milestone 1 has no worker queue, cancellation, or shared cache.
- **Alternatives considered:** Unlimited synchronous requests; background task infrastructure.
- **Consequences:** Predictable local resource use; dense production searches are deferred.

## 2026-07-11 — Use deterministic classical-element singularity conventions

- **Decision:** For circular inclined orbits set ω=0 and store argument of latitude in ν; for
  eccentric equatorial orbits set Ω=0 and store longitude of periapsis in ω; for circular
  equatorial orbits set Ω=ω=0 and store true longitude in ν.
- **Reason:** Classical angles are mathematically undefined at these singularities, but a repeatable
  round-trip and readable UI require an explicit convention.
- **Alternatives considered:** Return null angles; switch automatically to equinoctial elements;
  retain numerically unstable near-zero angles.
- **Consequences:** Responses remain six-element compatible and always include a convention note;
  future nonsingular elements should be a separate representation rather than silently changing COE.

## 2026-07-11 — Support open-conic analysis but reject finite-a parabolic input

- **Decision:** Analyze elliptic, parabolic, and hyperbolic Cartesian states; accept finite-a COE
  input for elliptic/hyperbolic cases; reject exactly parabolic reverse input because finite `a`
  cannot represent it.
- **Reason:** This preserves dimensional and physical correctness without adding a second p-based
  input schema inside the first UI.
- **Alternatives considered:** Use infinity/NaN for a; approximate e=1; require semi-latus rectum for
  every reverse conversion.
- **Consequences:** Parabolic state analysis returns null semi-major axis/period/apoapsis and a clear
  error explains why exact parabolic COE-to-state input needs a future p-based contract.

## 2026-07-11 — Treat the orbital animation as a geometry sketch

- **Decision:** Return core-generated conic samples and animate the browser marker uniformly in true
  anomaly, explicitly labeling it as non-time-accurate.
- **Reason:** The requested sketch should explain geometry without duplicating Kepler time-of-flight
  logic before the propagation milestone.
- **Alternatives considered:** Time-uniform Kepler propagation now; CSS-only orbit art; server video.
- **Consequences:** The visualization is interactive and scientifically honest; time propagation is
  deferred to Milestone 3.

## 2026-07-11 — Render preset central bodies at mean-radius scale

- **Decision:** Add mean body radius to the orbital-state contract, render a coordinate-scaled sphere,
  and flag periapsis below that radius. Earth, Mars, and Sun presets use rounded NASA fact-sheet
  volumetric mean radii; custom bodies require an explicit radius.
- **Reason:** A pixel-sized marker obscures the physical relationship between surface, periapsis,
  apoapsis, and orbit size.
- **Alternatives considered:** Fixed-pixel markers; exaggerated radii; ellipsoidal bodies with
  flattening and terrain.
- **Consequences:** The plot communicates clearance honestly and can show surface-intersecting input;
  the sphere is still a mean-radius approximation without oblateness or topography.

## 2026-07-11 — Use procedural representative body textures and an in-scene star shell

- **Decision:** Give the Sun, Moon, and eight planets deterministic procedural surface colors; add
  representative Saturn rings; render 220 non-interactive stars as a surrounding Plotly 3D shell.
- **Reason:** CSS stars remain behind the WebGL canvas and do not read as part of the 3D scene, while
  externally hosted photographic texture maps add licensing, availability, and runtime dependencies.
- **Alternatives considered:** CSS-only backdrop; NASA raster maps with a separate Three.js renderer;
  generated bitmap textures; plain solid-color spheres.
- **Consequences:** Space remains visible inside the rotatable plot and every preset is recognizable
  without network access. Surface patterns and rings are explicitly representative, not exact
  cartography, body orientation, or scientific albedo products.

## 2026-07-11 — Scope the first maneuver tool to circular impulsive studies

- **Decision:** Model Hohmann and bi-elliptic transfers between circular orbits, pure inclination
  changes, and an optimized inclination split across the two Hohmann burns.
- **Reason:** These studies form a coherent, independently verifiable educational tool without
  silently implying rendezvous phasing, finite-burn, or mass-performance fidelity.
- **Alternatives considered:** Add phasing and rendezvous immediately; accept arbitrary elliptical
  boundary orbits; perform scalar addition for combined maneuvers.
- **Consequences:** Inputs are central radii and the combined study uses vector differences plus a
  bounded scalar optimization. Phasing, RAAN constraints, finite burns, mass depletion, and
  perturbations remain explicit future work.

## 2026-09-05 — Complete the existing three laboratories

- Preserve the Python scientific core and all three implemented capabilities; no speculative
  low-thrust/CR3BP replacement or invented portfolio information.
- Make the first screen a usable orbital workspace with a lime-on-graphite theme, responsive
  panels, larger labels, shared lab navigation, and supported light mode.
- Use consistent endpoint TDB duration instead of civil days multiplied by 86400.
- Keep the built-in approximate ephemeris and disclose its fidelity; do not replace it with
  fabricated precision or claim solver closure proves physical ephemeris accuracy.
- Classify finite burn direction relative to preburn velocity and +h. The arrival apsis in
  the current +X-rotated geometry has a negative normal component.
- Preserve singular angle conventions, while improving near-equatorial atan2 precision.
- Introduce a runtime same-origin proxy and a production/local launcher. A Python-capable
  remote service is required before full publication; none is available in this session.


## 2026-09-05 — Add the first three proposed Earth laboratories

- **Scope:** Orbit propagation, perturbations, and ground tracks/station visibility as three new
  working laboratories. Existing tools and their equations remain available.
- **Frame:** Use the initial epoch's mean equator/equinox held inertially fixed; preserve km,
  km/s and SI seconds. J₂/atmosphere rotate around the fixed initial mean pole. UI angles use degrees.
- **Independent reference:** Solve elliptic Kepler without time stepping and compare with DOP853.
  A numerical two-body error and a selected-force physical separation are labelled differently.
- **Perturbations:** Include unnormalized WGS84 J₂, user-adjustable illustrative exponential
  density with a co-rotating atmosphere, and differential Sun/Moon gravity. Built-in ephemerides
  are interpolated at <=30-minute spacing. Do not imply empirical density or flight precision.
- **Ground geometry:** WGS84 ellipsoid; ERFA IAU 2006/2000A rotations through GCRS/ITRS. Use UT1≈UTC
  and zero polar motion, with explicit disclosure. No EOP downloads, mutable IERS settings,
  terrain, refraction, radio-link model, or perturbations in this first ground-track version.
- **Bounds:** 150–100000 km ordered radial apsis altitudes, 0.1–168 hours for dynamics (72 hours
  for ground tracks), 121–1441 display samples; stop integration at 120 km radial altitude.
- **Events:** Refine local elevation maxima and rise/set roots independently of plot samples.
  Clip and mark access intervals that intersect study boundaries.
- **Presentation:** Reuse the established theme, show physical scale and time playback, provide
  preset experiments and complete calculation walkthroughs. Local public-domain Natural Earth
  line data avoids an external map service. Remote hosting requirements remain unchanged.

## 2026-12-04 — Distribute self-contained desktop applications

Ship portable ZIPs for Apple Silicon macOS and x64 Windows. Package the existing educational UI, scientific package and API with Python 3.12. The system webview renders the exported pages, so end users can run the laboratories offline. Use unsigned builds until a signing identity is available. Publish native-tested archives as GitHub Release assets.

## 2026-12-19 — Sun, Earth and Moon laboratory conventions

- **Axes:** Report this laboratory in J2000 mean-ecliptic axes (ICRS rotated by the IAU 2006 J2000
  obliquity, frame bias ignored), with geocentric and heliocentric origins. The ecliptic plane is the
  natural reference for seeing Earth's tilt and the Moon's orbit. Other laboratories keep their axes.
- **Orientation:** Earth uses ERFA IAU 2006/2000A with UT1≈UTC and no polar motion, as the ground-track
  laboratory does. The Moon uses the IAU WGCCRE mean-Earth/polar-axis model (Archinal et al. 2011).
  The API returns each as a pole matrix and an unwrapped spin angle, so the browser can blend between
  samples without evaluating a rotation model.
- **Ephemeris:** Keep Astropy's built-in ephemeris (no downloads, works offline in the desktop build).
  The Moon is then good to tens of kilometres; this is disclosed and tested with a 60 km tolerance.
- **Surface maps:** Bundle two public-domain NASA maps (Blue Marble 2048×1024, LRO LROC colour
  1280×640; about 550 kB) under `frontend/public/textures`, so no map service is needed.
- **Display blending:** The browser interpolates between API samples only for smooth motion. Sample
  spacing stays at or below 0.4 days, so longitudes never jump more than 180° between samples.

## 2026-12-25 — Real missions, landing flight and the new design

- **Mission data:** Package a small set of JPL Horizons states instead of querying Horizons at run time,
  so the desktop build stays offline. Restart the calculation only after real burns and report the
  distance to the tracked path. Apollo 11 starts from NASA SP-4029 and marks which numbers were used.
- **Axes:** Mission paths are J2000 ecliptic. The turning view keeps the Moon on +X and the Moon's orbit
  in the X–Y plane.
- **Landing state:** Keep flight dynamics on the server in short stateless steps, so the frontend holds
  no equations. Positive tilt leans toward +downrange. Throttle between 0 and the engine's minimum is
  raised to the minimum.
- **Explanations:** Plain language comes first on every page and the derivation is closed by default.
  Equations are never removed, only moved behind a click.
- **Colour:** One colour per group, used for its header button, page band and controls. Status colours
  (good, warning) stay separate from group colours.
- **Typeface:** Bundle Archivo (OFL-1.1) through `@fontsource-variable/archivo`, so the offline desktop
  build looks the same as the web version.
- **Name:** The product is called Trajectarium, chosen by the owner because searches for the old name,
  Astrodynamics Workbench, lead elsewhere. The interface, API title, service id, desktop application,
  bundle identifier and release files use it. The scientific package stays `astrodynamics`, and internal
  names such as `workbench_desktop` and `WORKBENCH_DESKTOP` stay to keep the change small.
