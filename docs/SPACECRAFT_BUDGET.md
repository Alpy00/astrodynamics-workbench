# Spacecraft budget

`/tools/spacecraft-budget` asks how much a whole satellite changes when one part changes. The science is in
`backend/src/astrodynamics/spacecraft_budget.py`, the route is `POST /api/v1/spacecraft-budget/analyze`.

## The chain

A heavier camera needs a larger body, stronger wheels and more fuel, and each of those adds mass again. The calculation is
repeated until the mass no longer changes. If it does not settle, the page shows the gap that is left and no satellite.

| Part | Where it comes from | Marked as |
| --- | --- | --- |
| Camera | Area of the mirror, from one flown camera, or your own number | Rule of thumb or input |
| Radio | Transmitter power that closes the link at 10° above the horizon | Computed, mass by rule of thumb |
| Panels and battery | Energy balance with the longest shadow of the year | Computed |
| Wheels | Torque and momentum for the wanted turn, four wheels with one spare | Computed, mass by rule of thumb |
| Frame, heat control and wiring | A fixed share of the dry mass | Input |
| Margin | A share of the dry mass and of the power, added once | Input |
| Fuel | Rocket equation: keep the height, come down at the end, reserve | Computed |

Every number on the page carries its mark. The rules of thumb are few and simple:

- **Camera:** 195 kg and 400 W for a mirror of 65 cm (Pléiades), scaled with the area. The camera of SPOT 6 with 20 cm and
  18.5 kg was not used for the rule. It is the check, and the rule gives it to 3%.
- **Wheels:** a line through four wheels of one maker, from 1 N·m·s with 1.1 kg to 16 N·m·s with 7.5 kg.

## Results

| Design | Mass at launch |
| --- | --- |
| 35 cm mirror, 510 km, 5 years | 164 kg |
| 70 cm mirror | 492 kg |
| A turn in 20 s instead of 40 s | 172 kg |
| 400 km high | 185 kg |
| 3,000 m/s of reserve | Does not settle |

One more kilogram of equipment makes the whole satellite 1.9 kg heavier.

## Left out

Shape and strength of the frame, temperatures, radiation, the launch adapter, and the price. The density of the air is a yearly
mean. In years of high solar activity it is several times higher, and then the fuel for keeping the height grows too.

## Checks (`tests/test_spacecraft_budget.py`)

| Check | Reference | Tolerance |
| --- | --- | --- |
| Total mass | One linear equation solved directly | 0.1% |
| Parts | Add up to the total, each margin once | 0.01 kg |
| Fuel | Rocket equation | 0.1% |
| Panels and battery | By hand | 1% and 2% |
| Transmitter | Link budget closes with exactly the wanted margin | 0.03 dB |
| Wheels | Pointing gives the wanted turn time | 0.1% |
| Any start value | The same mass | 1 in ten million |

## Sources

- [Camera of SPOT 6 and 7](https://space.oscar.wmo.int/instruments/view/naomi_spot), WMO OSCAR.
- [Camera of Pléiades](https://earth.esa.int/eogateway/missions/pleiades/description), ESA.
- [Reaction wheels from 1 to 16 N·m·s](https://www.bluecanyontech.com/wp-content/uploads/Reaction-Wheels-1_2025.pdf), Blue
  Canyon Technologies.
- Wertz, Everett and Puschell, [Space Mission Engineering](https://openlibrary.org/isbn/9781881883159): usual shares and margins.
