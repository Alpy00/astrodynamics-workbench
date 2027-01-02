# Pointing

`/tools/pointing` asks whether a satellite can turn to its next target in time. The science is in
`backend/src/astrodynamics/pointing.py`, the route is `POST /api/v1/pointing/analyze`.

## The model

- A rigid box with thin panels to the left and right, and one reaction wheel per axis. The body turns when a wheel is pushed the
  other way: `I ω̇ = u + d − ω × (I ω + h)` and `ḣ = −u`.
- Pictures lie left and right of the path. After each one the planner takes the next one it can reach, and skips the others.
- Every turn is planned as speeding up, coasting and braking, with 85% of the torque and of the free wheel momentum.
- Ten times a second the controller reads the attitude, with noise, and corrects error and rate. Its answer comes one step
  later. This delay is why a control that is too strong starts to shake.
- A steady push from outside slowly fills the wheels. No wheel takes more than its limit: the torque of each step stops exactly
  where the wheel is full, with the delay of the controller counted in.

Axes are x forward, y left and z up. The camera looks down. The local axes turn once per lap.

## Results

Six pictures, 60° apart, one every 45 s:

| Satellite | Taken | Blurred | Skipped | One turn |
| --- | --- | --- | --- | --- |
| 120 kg, wheels of 0.2 N·m and 4 N·m·s | 6 | 0 | 0 | 27 s |
| 1,500 kg with weak wheels | 2 | 0 | 4 | 216 s |
| Wheels 70% full at the start | 3 | 0 | 3 | 35 s |
| Control too strong | 2 | 4 | 0 | 27 s |
| Control too gentle | 3 | 0 | 3 | 27 s, then 30 s of rest |

## Left out

Bending panels, moving fuel, wheel friction, errors of a real star camera beyond simple noise, and the thrusters or coils that
empty the wheels.

## Checks (`tests/test_pointing.py`)

| Check | Reference |
| --- | --- |
| Angular momentum without a push from outside | Constant, also while the wheels work |
| Energy while the wheels rest | Constant, in a tumbling motion |
| Quaternions | SciPy |
| Turn time with and without coasting | By hand: 20 s and 25 s |
| Inertia of body and panels | Closed formulas |
| Steady push | Fills the wheels at the expected rate |
| Fill level | At most 100%, also with 100 N·m wheels and with almost no storage |

## Sources

- Wertz (ed.), [Spacecraft Attitude Determination and Control](https://doi.org/10.1007/978-94-009-9907-7).
- Markley and Crassidis, [Fundamentals of Spacecraft Attitude Determination and
  Control](https://doi.org/10.1007/978-1-4939-0802-8).
