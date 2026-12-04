# Orbital-elements API examples

## Cartesian state to classical elements

```bash
curl -X POST http://localhost:8000/api/v1/orbital-elements/state-to-elements \
  -H 'Content-Type: application/json' \
  -d '{
    "position_km": [6524.834, 6862.875, 6448.296],
    "velocity_km_s": [4.901327, 5.533756, -1.976341],
    "gravitational_parameter_km3_s2": 398600.4418,
    "central_body_radius_km": 6371,
    "samples": 241
  }'
```

## Classical elements to Cartesian state

Public angular inputs use degrees; the scientific core converts to radians explicitly.

```bash
curl -X POST http://localhost:8000/api/v1/orbital-elements/elements-to-state \
  -H 'Content-Type: application/json' \
  -d '{
    "semi_major_axis_km": 10000,
    "eccentricity": 0.25,
    "inclination_deg": 35,
    "raan_deg": 40,
    "argument_of_periapsis_deg": 60,
    "true_anomaly_deg": 25,
    "gravitational_parameter_km3_s2": 398600.4418,
    "central_body_radius_km": 6371,
    "samples": 241
  }'
```

Both endpoints return the converted state, classical elements in radians and degrees, invariants,
periapsis/apoapsis/period where defined, conic classification, singularity convention, frame
contract, assumptions, and plot-ready positions.

When `central_body_radius_km` is supplied, the response repeats it and returns
`surface_intersection` by comparing periapsis radius with the supplied mean-radius sphere.
