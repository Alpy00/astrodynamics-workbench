# Atmospheric entry

`/tools/atmospheric-entry` asks how steeply a capsule should come home. It flies the same capsule at three angles. The
science is in `backend/src/astrodynamics/atmospheric_entry.py` and `air.py`, the route is
`POST /api/v1/atmospheric-entry/analyze`.

## The air (`air.py`)

Up to 86 km the U.S. Standard Atmosphere 1976 is computed from its definition: seven layers with a straight temperature
line in hydrostatic balance. From 86 to 150 km the logarithm of the published density is interpolated. Launch to orbit uses
the same air. Weather changes the real density at one height by tens of percent.

## The flight

- Motion in one plane over a spherical Earth that does not turn. Speeds are speeds through the air.
- Gravity of a point mass, drag `½ ρ v² C_D A` and, if wanted, lift that always points up.
- The air counts from 125 km. The flight ends at 10 km, where a parachute would open, or when the capsule climbs back
  through 125 km. A Kepler arc then gives the time until it returns.
- Heating is that of the hottest point of the nose: Sutton and Graves for the air that touches it, and above 9 km/s Tauber
  and Sutton for the glowing air in front of it. A burning heat shield is not modelled.
- The load in g counts drag and lift together. This is what a passenger feels.

The **corridor** is the range of angles that neither skips out nor exceeds the chosen load. A second corridor shows what
steering gains, with a lift of 0.3 times the drag. It points down at the shallow edge, which holds the capsule in the air, and up at the
steep edge, which softens the flight.

## Results

A capsule of 5,500 kg, 3.9 m wide, without lift, limit 12 g:

| Entry | Angle | Highest load | Hottest moment | Total heat |
| --- | --- | --- | --- | --- |
| 7.8 km/s, low orbit | 1.5° | 8.6 g | 54 W/cm² | 7.5 kJ/cm² |
| | 4° | 13.0 g | 78 W/cm² | 5.2 kJ/cm² |
| | 12° | 36.3 g | 138 W/cm² | 3.1 kJ/cm² |
| 11 km/s, from the Moon | 3° | skips out | 5 W/cm² | |
| | 6° | 7.9 g | 442 W/cm² | 24.5 kJ/cm² |
| | 12° | 59.0 g | 1,430 W/cm² | 17.6 kJ/cm² |

The shallow flight is gentle but takes 2.4 times as much heat as the steep one. From the Moon the corridor is only 5.6° to
6.3°. Steering widens it to 5.1° to 7.7°.

## Left out

The turning Earth, wind and weather, rolling the capsule, the burning shield, and everything below 10 km. The formula for
glowing air was fitted to 10 to 16 km/s and noses of 0.3 to 3 m. The page says so when an input lies outside.

## Checks (`tests/test_air.py`, `tests/test_atmospheric_entry.py`)

| Check | Reference | Tolerance |
| --- | --- | --- |
| Density up to 86 km | Published table of the 1976 standard | 0.06% |
| Density from 86 to 150 km | Gas law with the pressure, temperature and molar mass of the same source | 1% |
| Pressure against the weight of the air | Hydrostatic balance | 0.001% |
| No air | No drag, no heat, constant energy | Rounding |
| Peak load on a straight path | Allen and Eggers | 0.2% |
| Stardust, 2006: 32.89 g in flight | Desai and Qualls | 15% |
| Stardust: 1,200 W/cm² planned | NASA | 30% |
| Way back after a skip | Kepler | 1 m |
| Ten times smaller step | The same flight | 0.03% in the load |

The winter air over Utah was not the standard one, so an exact match with Stardust cannot be expected.

## Sources

- [U.S. Standard Atmosphere 1976, tables](https://www.pdas.com/bigtables.html), Public Domain Aeronautical Software.
- Allen and Eggers, [NACA Report 1381](https://ntrs.nasa.gov/citations/19930091020) (1958).
- Tauber and Sutton, [radiative heating relations](https://ntrs.nasa.gov/citations/19910048758) (1991). Both heating
  formulas with their table: [arXiv:2611.16291](https://arxiv.org/abs/2611.16291).
- Desai and Qualls, [Stardust entry reconstruction](https://ntrs.nasa.gov/citations/20080008567), AIAA 2008-1198.
