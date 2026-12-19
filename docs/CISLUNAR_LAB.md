# Earth–Moon orbits laboratory — 2026-12-19

`POST /api/v1/cislunar/analyze` computes a periodic orbit of the Earth–Moon circular restricted
three-body problem (CR3BP), places it in its family, and measures how errors grow. An empty JSON
object returns the Gateway-like 9:2 near-rectilinear halo orbit (NRHO) shown in the interface.

| Module | Role |
| --- | --- |
| `cr3bp.py` | Equations of motion, Jacobi constant, libration points, transition matrix, differential correction, continuation and families |
| `cislunar.py` | Laboratory analysis: orbit selection, drift study, manifolds, zero-velocity map, output conversion |

## Model

- **Dynamics.** Earth and Moon are point masses on circular orbits about their barycentre. The Sun,
  lunar eccentricity and non-spherical gravity are ignored. μ = GM_Moon / (GM_Earth + GM_Moon) =
  0.0121506 from the project's Earth and Moon GM values.
- **Units.** Internally non-dimensional: L = 384,400 km, T* = sqrt(L³ / (GM_Earth + GM_Moon)) ≈ 4.34 days.
  `to_km`, `to_km_s`, `to_days` and `from_days` convert at the boundary.
- **Frames.** The core uses barycentric rotating axes: x from Earth to Moon, z along the Moon's orbital
  angular momentum. The API returns Moon-centred rotating axes (the same axes, origin moved to the Moon),
  in km, km/s and days.
- **Integration.** DOP853 with relative and absolute tolerance 1e-12. The 6×6 state transition matrix is
  integrated with the state.

## Orbits and families

- **Correction.** Symmetric orbits start on the x–z plane with velocity along y. The state is integrated
  to the next y = 0 crossing. Newton steps on (x₀, ẏ₀) for planar orbits, or (x₀, z₀, ẏ₀) for halos,
  make that crossing perpendicular (ẋ = ż = 0). A period constraint can be added.
- **Lyapunov families** start from the linear solution with an amplitude of 1e-3 L (about 384 km).
- **Halo families** branch where a Lyapunov orbit's vertical multiplier pair reaches +1. The branch
  point is found by root finding on the trace of the vertical monodromy block.
- **Continuation.** Pseudo-arclength steps grow the family towards the Moon. A family stops 250 km above
  the lunar surface, where the closest approach starts to grow again, or after 70 members.
- **Naming.** Northern halos reach their largest out-of-plane distance above the Moon's orbital plane
  (+z), southern halos below it. The 9:2 NRHO is a southern L2 halo, so its perilune is over the
  lunar north pole.
- **Monodromy.** Time-reversal symmetry gives M = R Φ(T/2)⁻¹ R Φ(T/2) with R = diag(1, −1, 1, −1, 1, −1),
  so each member needs only half a period. The stability index is ν = (|λ|max + 1/|λ|max) / 2.
- Families are cached per process (`lru_cache`, at most four per kind). A cold request takes about
  5–12 s; later requests for the same family take under one second plus the drift and manifold study.

## Studies

- **Drift without corrections.** One velocity error along the direction of motion at t = 0. Deviation
  is the distance from the periodic orbit at the same time. It stops at an Earth or Moon impact or at
  100,000 km. The tenfold time is T ln 10 / ln |λ|max.
- **Manifolds.** Monodromy eigenvectors are carried along the orbit by the transition matrix. Each path
  starts a fixed distance (default 50 km) from the orbit, on both sides. Unstable paths run forward,
  stable paths backward. Orbits with |λ|max < 1.05 have no manifolds drawn.
- **Zero-velocity map.** Cells where 2Ω(x, y, 0) < C are unreachable in the Moon's orbital plane.
  The response lists the Jacobi constant of L1, L2 and L3 and whether each neck is open.

## Default results

| Case | Period | Perilune altitude | Apolune radius | Stability index |
| --- | --- | --- | --- | --- |
| 9:2 L2 southern NRHO | 6.562 d | 1,512 km | 71,222 km | 1.32 |
| L1 northern halo, 20 % | 12.01 d | 46,755 km | 67,152 km | 686 |
| L2 Lyapunov, 30 % | 15.05 d | 42,769 km | 77,057 km | 506 |

A 1 cm/s velocity error grows to 100 km after 23 days on the NRHO and after 10 days on the L1 halo.

## Checks

`backend/tests/test_cislunar.py` includes these independent checks:

- μ against the published Earth–Moon value, and the collinear points against published positions
  (L1 0.836915, L2 1.155682, L3 −1.005063). L4 and L5 are equilateral.
- Jacobi constant conserved to 1e-10 over 30 days.
- Transition matrix against central finite differences.
- Smallest Lyapunov orbits against the linear period 2π/λ.
- Halo bifurcations against published Jacobi constants and periods (L1 3.1743, 2.743; L2 3.1521, 3.4155).
- The 9:2 NRHO initial state (1.0221, 0, −0.1821, 0, −0.1033, 0) and its perilune radius near 3,250 km.
- Orbit closure to 1e-9, the symmetry shortcut against full integration, det M = 1 and reciprocal
  multiplier pairs.
- Northern and southern families as mirror images.
- Drift that starts as velocity error × time, manifolds that start beside the orbit and leave it, and
  a planar orbit that never enters the forbidden region.
- Input validation and the HTTP route.

## Limits and next steps

The CR3BP orbit is a design starting point. In the real ephemeris these orbits are quasi-periodic and
need regular small burns. Natural next steps are an ephemeris refinement with multiple shooting,
a station-keeping cost estimate, and an Earth–Moon transfer with lunar orbit insertion that targets
these orbits.
