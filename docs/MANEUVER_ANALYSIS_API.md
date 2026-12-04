# Maneuver Analysis API

## Endpoint

`POST /api/v1/maneuvers/analyze`

The endpoint compares ideal impulsive maneuvers between two circular orbits around one central
body. Internal units are km, km/s, s, radians, and km³/s². User-facing inclination input is degrees
and is converted at the scientific-core boundary.

## Request example

```json
{
  "initial_orbit_radius_km": 7000,
  "final_orbit_radius_km": 42164,
  "intermediate_apoapsis_km": 100000,
  "inclination_change_deg": 28.5,
  "gravitational_parameter_km3_s2": 398600.436,
  "central_body_radius_km": 6371.0084,
  "samples": 181
}
```

Orbit inputs are radii from the central-body center, not altitudes. The intermediate bi-elliptic
radius must exceed both circular radii. When a mean body radius is supplied, both circular orbit
radii must exceed it.

## Response contents

- Hohmann burn components, total Δv, and coast time.
- Bi-elliptic three-burn components, total Δv, and two-arc coast time.
- Ordered burn-event metadata for animation: label, Δv, direction, and plane-change component.
- Pure inclination-change cost at both circular orbits and the slowest Hohmann apsis.
- Optimal inclination split across the two Hohmann burns, vector-combined burn magnitudes,
  separate-maneuver baseline, and savings.
- Lower-Δv transfer, Δv difference, and bi-elliptic/Hohmann time ratio.
- Plot-ready circular, transfer-arc, and plane-change position arrays in km.
- Plot-ready optimized combined-transfer and inclined final-orbit arrays.
- Frame and modeling assumptions.

## Model limits

Boundary orbits are circular, burns are instantaneous, and coast arcs are unperturbed point-mass
two-body motion. The comparison excludes phasing, rendezvous epoch, finite burn duration,
propellant/mass modeling, J2, drag, third bodies, launch-site geometry, uncertainty, and RAAN or
argument-of-latitude constraints.

Burn directions are reported as `prograde`, `retrograde`, `normal`, or a combined tangential-plus-
normal direction. “Normal” denotes the out-of-plane component used to rotate the orbital plane.
