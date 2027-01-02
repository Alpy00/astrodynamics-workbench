"""Mass and power of a small Earth satellite whose parts depend on each other.

A heavier camera needs a larger body, stronger wheels and more fuel, and each of those adds mass
again. The size is found by repeating the calculation until the mass no longer changes.

Chain
-----
* Camera: mass and working power from the mirror, or given.
* Radio: data per day and contact time give the rate. The link budget gives the transmitter power
  that this rate needs with this antenna at 10 deg above the horizon.
* Power: loads averaged over a lap, plus the power margin. Panels and battery follow from the
  longest shadow of the year with the energy balance of ``eclipse_power``.
* Wheels: size and mass give the inertia, and the wanted turn gives torque and momentum with the
  formulas of ``pointing``. Four equal wheels, one of them spare.
* Structure, heat control and wiring: a fixed share of the dry mass.
* Mass margin: a share of the dry mass, added once. Fuel is computed for the mass with margin.
* Fuel: rocket equation for keeping the height, for the last burn down and for a reserve.

Every part carries a source: ``input`` (given by the user), ``estimate`` (rule of thumb from real
parts) or ``computed`` (follows from the other numbers by physics).

If the repetition does not settle, or if structure takes all of the mass, there is no valid
satellite. The result then has ``converged = False``, the remaining gap, and no parts.

Units: kg, W, Wh, m, m/s, N m, N m s. Data in Gbit.
"""

from dataclasses import dataclass, replace
from functools import lru_cache
from math import exp, isfinite, pi, radians, sin, sqrt

import numpy as np

from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS, EarthOrbit
from astrodynamics.earth_observation import Camera
from astrodynamics.eclipse_power import PowerSystem, illumination, size_power
from astrodynamics.exceptions import ValidationError
from astrodynamics.link_budget import RadioLink
from astrodynamics.orbit_lifetime import density
from astrodynamics.pointing import USED_SHARE, PointingDesign, wheels_for_turn

SOLAR_CONSTANT_W_M2 = 1361.0
G0 = 9.80665
AU_KM = 149_597_870.7
DRAG_COEFFICIENT = 2.2
LOWEST_ELEVATION_DEG = 10.0
RE_ENTRY_PERIGEE_KM = 50.0
WHEELS = 4

# Two flown cameras: SPOT 6 NAOMI (0.20 m, 18.5 kg) and Pleiades HiRI (0.65 m, 195 kg, 400 W).
CAMERA_KG_AT_650MM = 195.0
CAMERA_W_AT_650MM = 400.0
# Wheels of one maker: 1, 4, 8 and 16 N m s weigh 1.1, 3.2, 4.4 and 7.5 kg.
WHEEL_MOMENTUM_NMS = (1.0, 4.0, 8.0, 16.0)
WHEEL_KG = (1.1, 3.2, 4.4, 7.5)
_WHEEL_SLOPE, _WHEEL_LOG = np.polyfit(np.log(WHEEL_MOMENTUM_NMS), np.log(WHEEL_KG), 1)


@dataclass(frozen=True)
class BudgetDesign:
    altitude_km: float = 510.0
    crossing_hour: float = 10.5
    years: float = 5.0
    # Camera
    mirror_m: float = 0.35
    camera_mass_kg: float | None = None  # None: estimated from the mirror
    camera_power_w: float | None = None
    camera_minutes: float = 4.0  # per lap
    # Radio
    data_gbit_day: float = 1000.0
    contact_minutes_day: float = 60.0
    transmitter_w: float | None = None  # None: just enough for the data
    antenna_m: float = 0.2
    frequency_ghz: float = 8.2
    ground_dish_m: float = 3.7
    radio_mass_kg: float = 4.0
    radio_efficiency: float = 0.25
    antenna_kg_m2: float = 6.0
    # Turning
    turn_deg: float = 60.0
    turn_s: float = 40.0
    # Everything else on board
    other_mass_kg: float = 20.0
    other_power_w: float = 100.0
    # Power
    array_efficiency: float = 0.22
    array_kg_m2: float = 4.0
    battery_wh_kg: float = 130.0
    depth_limit_percent: float = 30.0
    # Body, fuel and margins
    body_density_kg_m3: float = 250.0
    structure_percent: float = 25.0
    isp_s: float = 220.0
    reserve_m_s: float = 30.0
    air_factor: float = 1.0
    tank_percent: float = 15.0
    mass_margin_percent: float = 20.0
    power_margin_percent: float = 20.0

    def validate(self) -> None:
        for label, name, low, high in (
            ("Height of the orbit (km)", "altitude_km", 250, 1500),
            ("Crossing time (h)", "crossing_hour", 0, 24),
            ("Years", "years", 0, 25),
            ("Mirror (m)", "mirror_m", 0.01, 3),
            ("Camera mass (kg)", "camera_mass_kg", 0, 10_000),
            ("Camera power (W)", "camera_power_w", 0, 20_000),
            ("Camera minutes per lap", "camera_minutes", 0, 90),
            # 100,000 Mbit/s for a whole day are 8.64e6 Gbit.
            ("Data per day (Gbit)", "data_gbit_day", 0, 1e7),
            ("Contact per day (minutes)", "contact_minutes_day", 1, 1440),
            ("Transmitter (W)", "transmitter_w", 0, 20_000),
            ("Antenna (m)", "antenna_m", 0.05, 5),
            ("Frequency (GHz)", "frequency_ghz", 1, 50),
            ("Dish on the ground (m)", "ground_dish_m", 0.5, 40),
            ("Radio mass (kg)", "radio_mass_kg", 0, 1000),
            ("Radio efficiency", "radio_efficiency", 0.01, 1),
            ("Antenna mass per area (kg/m2)", "antenna_kg_m2", 0, 100),
            ("Turn (deg)", "turn_deg", 0.5, 180),
            ("Time for the turn (s)", "turn_s", 2, 3600),
            ("Other mass (kg)", "other_mass_kg", 0, 10_000),
            ("Other power (W)", "other_power_w", 1, 20_000),
            ("Panel efficiency", "array_efficiency", 0.02, 0.5),
            ("Panel mass per area (kg/m2)", "array_kg_m2", 0.1, 50),
            ("Battery (Wh/kg)", "battery_wh_kg", 5, 1000),
            ("Deepest discharge (%)", "depth_limit_percent", 5, 100),
            ("Body density (kg/m3)", "body_density_kg_m3", 20, 3000),
            ("Structure share (%)", "structure_percent", 0, 95),
            ("Exhaust strength Isp (s)", "isp_s", 30, 5000),
            ("Reserve (m/s)", "reserve_m_s", 0, 10_000),
            ("Air density factor", "air_factor", 0, 20),
            ("Tank share (%)", "tank_percent", 0, 100),
            ("Mass margin (%)", "mass_margin_percent", 0, 100),
            ("Power margin (%)", "power_margin_percent", 0, 100),
        ):
            value = getattr(self, name)
            if value is None:
                continue
            if not isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{label} must be between {low:g} and {high:g}.")

    @property
    def period_s(self) -> float:
        return 2 * pi * sqrt((EARTH_RADIUS + self.altitude_km) ** 3 / EARTH_MU)

    @property
    def speed_m_s(self) -> float:
        return 1000 * sqrt(EARTH_MU / (EARTH_RADIUS + self.altitude_km))


def camera_estimate(mirror_m: float) -> tuple[float, float]:
    """Mass (kg) and working power (W): both grow with the area of the mirror."""
    share = (mirror_m / 0.65) ** 2
    return CAMERA_KG_AT_650MM * share, CAMERA_W_AT_650MM * share


def wheel_mass_kg(momentum_nms: float) -> float:
    """Mass of one wheel from a power law through four real ones."""
    return float(np.exp(_WHEEL_LOG) * momentum_nms**_WHEEL_SLOPE)


def slant_range_km(altitude_km: float, elevation_deg: float) -> float:
    radius, low = EARTH_RADIUS + altitude_km, radians(elevation_deg)
    return sqrt(radius**2 - (EARTH_RADIUS * np.cos(low)) ** 2) - EARTH_RADIUS * sin(low)


def transmitter_power_w(design: BudgetDesign) -> dict:
    """Radio power for the wanted rate, from the link budget with a 1 W transmitter.

    ``needed_w`` is that power. ``radio_w`` is what the radio really sends with: the same, or the
    transmitter that the design names.
    """
    rate = design.data_gbit_day * 1e9 / (design.contact_minutes_day * 60)
    wavelength = 0.299792458 / design.frequency_ghz
    gain = 10 * np.log10(0.55 * (pi * design.antenna_m / wavelength) ** 2)
    if gain < 0:
        raise ValidationError("The antenna is too small for this radio wave.")
    link = RadioLink(
        frequency_ghz=design.frequency_ghz,
        transmitter_power_w=1.0,
        satellite_antenna_gain_dbi=float(gain),
        dish_diameter_m=design.ground_dish_m,
        data_rate_bps=max(rate, 1.0),
        aiming_error_deg=0.5,
    ).validate()
    distance = slant_range_km(design.altitude_km, LOWEST_ELEVATION_DEG)
    short_db = 10 * np.log10(max(rate, 1.0)) - link.rate_limit_db(distance, LOWEST_ELEVATION_DEG)
    needed = float(10 ** (short_db / 10)) if rate > 0 else 0.0
    return {
        "rate_mbit_s": rate / 1e6,
        "needed_w": needed,
        "radio_w": needed if design.transmitter_w is None else design.transmitter_w,
        "gain_dbi": float(gain),
        "distance_km": distance,
        "half_beam_deg": 35 * wavelength / design.antenna_m,
    }


@lru_cache(maxsize=64)
def _one_watt(altitude_km: float, crossing_hour: float, efficiency: float, depth: float):
    """Panel area and battery for a steady load of 1 W, in the longest shadow of the year.

    Circular orbit, sun-tracking panels. The Sun stands up to 23.44 deg north or south, and the
    plane keeps its solar time. The equation of time is left out.
    """
    radius = EARTH_RADIUS + altitude_km
    period = 2 * pi * sqrt(radius**3 / EARTH_MU)
    # Tilt that lets the plane follow the Sun: 360 deg in 365.2422 days, from J2.
    wanted = 2 * pi / (365.2422 * 86400)
    cosine = -wanted / (
        1.5 * 1.08262668e-3 * sqrt(EARTH_MU / radius**3) * (EARTH_RADIUS / radius) ** 2
    )
    tilt = np.arccos(max(-1.0, cosine))
    hour = radians((crossing_hour - 12) * 15)
    grid = np.linspace(0, period, 2881)
    angle = 2 * pi * grid / period
    ascending, up = np.array([1.0, 0, 0]), np.array([0, np.cos(tilt), np.sin(tilt)])
    place = radius * (np.outer(np.cos(angle), ascending) + np.outer(np.sin(angle), up))
    worst = None
    for declination in np.radians(np.linspace(-23.44, 23.44, 13)):
        sun = AU_KM * np.array(
            [
                np.cos(declination) * np.cos(hour),
                -np.cos(declination) * np.sin(hour),
                np.sin(declination),
            ]
        )
        light = illumination(place, sun)
        dark = float(np.mean(1 - light[:-1]))
        if worst is None or dark > worst[0]:
            worst = (dark, light)
    dark, light = worst
    # Start in full light, so that the lap holds one whole shadow.
    first = int(np.argmin(light[:-1])) if dark > 0 else 0
    light = np.roll(light[:-1], -first - 1)
    light = np.append(light, light[0])
    system = PowerSystem(
        array_area_m2=1.0,
        array_efficiency=efficiency,
        load_w=1.0,
        battery_wh=1.0,
        depth_limit_percent=depth,
    )
    orbit = EarthOrbit(perigee_altitude_km=altitude_km, apogee_altitude_km=altitude_km)
    size = size_power(grid, SOLAR_CONSTANT_W_M2 * efficiency * light, orbit, system)
    return size["array_area_m2"], size["battery_wh"], dark * period / 60


def _fuel_speeds(design: BudgetDesign, area_m2: float, mass_kg: float) -> dict:
    """Speed changes (m/s) against drag, for the end and in reserve."""
    drag = (
        0.5
        * float(density(design.altitude_km, design.air_factor))
        * design.speed_m_s**2
        * DRAG_COEFFICIENT
        * area_m2
        / mass_kg
    )
    radius, low = EARTH_RADIUS + design.altitude_km, EARTH_RADIUS + RE_ENTRY_PERIGEE_KM
    down = design.speed_m_s * (1 - sqrt(2 * low / (radius + low)))
    return {
        "drag": drag * design.years * 365.25 * 86400,
        "down": down,
        "reserve": design.reserve_m_s,
    }


def _fixed(design: BudgetDesign) -> dict:
    """Everything that does not depend on the total mass."""
    estimate_kg, estimate_w = camera_estimate(design.mirror_m)
    camera_kg = estimate_kg if design.camera_mass_kg is None else design.camera_mass_kg
    camera_w = estimate_w if design.camera_power_w is None else design.camera_power_w
    radio = transmitter_power_w(design)
    radio_dc = radio["radio_w"] / design.radio_efficiency
    lap_min = design.period_s / 60
    if design.camera_minutes > lap_min:
        raise ValidationError("The camera cannot work longer than one lap per lap.")
    contact = design.contact_minutes_day / 1440 * lap_min
    loads = [
        ("camera", camera_w, design.camera_minutes),
        ("radio", radio_dc, contact),
        ("other", design.other_power_w, lap_min),
    ]
    average = sum(watts * minutes / lap_min for _, watts, minutes in loads)
    power_margin = average * design.power_margin_percent / 100
    area, battery, shadow = _one_watt(
        design.altitude_km,
        design.crossing_hour,
        design.array_efficiency,
        design.depth_limit_percent,
    )
    load = average + power_margin
    return {
        "camera_kg": camera_kg,
        "radio": radio,
        "radio_kg": design.radio_mass_kg + design.antenna_kg_m2 * pi * design.antenna_m**2 / 4,
        "loads": loads,
        "lap_min": lap_min,
        "average_w": average,
        "power_margin_w": power_margin,
        "load_w": load,
        "array_m2": area * load,
        "battery_wh": battery * load,
        "shadow_min": shadow,
        "array_kg": design.array_kg_m2 * area * load,
        "battery_kg": battery * load / design.battery_wh_kg,
    }


def _body(design: BudgetDesign, total_kg: float, array_m2: float) -> tuple[float, float, float]:
    """Width and height of the box and span of the panels, m."""
    width = (total_kg / design.body_density_kg_m3 / 1.25) ** (1 / 3)
    width = max(width, 1.2 * design.mirror_m)
    return width, 1.25 * width, width + array_m2 / width


def _parts(design: BudgetDesign, fixed: dict, total_kg: float) -> dict:
    """All masses that follow if the satellite weighs ``total_kg``."""
    width, height, span = _body(design, total_kg, fixed["array_m2"])
    inertia = PointingDesign(
        mass_kg=total_kg,
        width_m=width,
        height_m=height,
        panel_mass_kg=min(fixed["array_kg"], 0.9 * total_kg),
        panel_span_m=span,
    ).inertia[0]
    torque, momentum = wheels_for_turn(inertia, radians(design.turn_deg), design.turn_s)
    torque, momentum = torque / USED_SHARE, momentum / USED_SHARE
    wheels = WHEELS * wheel_mass_kg(momentum)
    # Seen from the front: the box and half of the panels, which turn with the Sun.
    area = width * height + fixed["array_m2"] / 2
    speeds = _fuel_speeds(design, area, total_kg)
    share = 1 - exp(-sum(speeds.values()) / (G0 * design.isp_s))
    fuel = total_kg * share
    tank = design.tank_percent / 100 * fuel
    bare = (
        fixed["camera_kg"]
        + fixed["radio_kg"]
        + fixed["array_kg"]
        + fixed["battery_kg"]
        + wheels
        + tank
        + design.other_mass_kg
    )
    dry = bare / (1 - design.structure_percent / 100)
    margin = dry * design.mass_margin_percent / 100
    return {
        "total": dry + margin + fuel,
        "dry": dry,
        "margin": margin,
        "fuel": fuel,
        "tank": tank,
        "wheels": wheels,
        "structure": dry - bare,
        "torque": torque,
        "momentum": momentum,
        "inertia": inertia,
        "speeds": speeds,
        "size": (width, height, span),
    }


def solve(
    design: BudgetDesign,
    steps: int = 3000,
    tolerance: float = 1e-9,
    start_kg: float | None = None,
) -> dict:
    """Repeat until the mass that comes out is the mass that went in.

    A gap that has grown for 25 rounds in a row will not close any more, so the search stops.
    """
    fixed = _fixed(design)
    total = start_kg
    if total is None:  # the parts alone, without a frame, wheels or fuel
        known = ("camera_kg", "radio_kg", "array_kg", "battery_kg")
        total = design.other_mass_kg + sum(fixed[key] for key in known)
    history, gap, parts, growing = [total], float("inf"), None, 0
    for _ in range(steps):
        parts = _parts(design, fixed, total)
        before, gap = abs(gap), parts["total"] - total
        growing = growing + 1 if abs(gap) >= before else 0
        total = parts["total"]
        history.append(total)
        if abs(gap) <= tolerance * total:
            break
        if growing >= 25 or not isfinite(total):
            break
    converged = abs(gap) <= tolerance * total
    if converged:
        parts = _parts(design, fixed, total)
    return {
        "converged": converged,
        "gap_kg": abs(gap),
        "history_kg": history,
        "fixed": fixed,
        "parts": parts,
        "total_kg": total,
    }


# Inputs for the question "which one matters most": key, words and factor. A turn in less time and
# a smaller antenna are the changes that make the task harder.
CHANGES = (
    ("mirror_m", "A mirror 10% wider", 1.1),
    ("data_gbit_day", "10% more data", 1.1),
    ("antenna_m", "An antenna 10% smaller", 0.9),
    ("turn_s", "Turns in 10% less time", 0.9),
    ("other_power_w", "10% more power for other equipment", 1.1),
    ("other_mass_kg", "Other equipment 10% heavier", 1.1),
    ("structure_percent", "A frame with a 10% larger share", 1.1),
    ("years", "10% more years", 1.1),
)


def _mass_changes(design: BudgetDesign, total: float) -> list[dict]:
    found = []
    for name, words, factor in CHANGES:
        try:
            changed = replace(design, **{name: getattr(design, name) * factor})
            changed.validate()
            other = solve(changed)
        except ValidationError:
            continue
        found.append(
            {
                "input": name,
                "change": words,
                "added_kg": round(other["total_kg"] - total, 3) if other["converged"] else None,
            }
        )
    # Changes that leave no valid satellite come first.
    return sorted(
        found, key=lambda item: (item["added_kg"] is not None, -(item["added_kg"] or 0.0))
    )


def _antenna_study(design: BudgetDesign) -> dict:
    widths = np.unique(np.round(np.geomspace(0.1, 1.5, 24), 3))
    masses, watts = [], []
    for width in widths:
        try:
            other = solve(replace(design, antenna_m=float(width)))
        except ValidationError:  # too small for this radio wave
            masses.append(None)
            watts.append(None)
            continue
        masses.append(round(other["total_kg"], 2) if other["converged"] else None)
        watts.append(float(f"{other['fixed']['radio']['radio_w'] / design.radio_efficiency:.4g}"))
    return {"antenna_m": widths.tolist(), "total_kg": masses, "radio_w": watts}


@lru_cache(maxsize=64)
def analyze_budget(design: BudgetDesign) -> dict:
    """Mass and power budget of one design. The result is cached; do not change it."""
    design.validate()
    found = solve(design)
    fixed, parts = found["fixed"], found["parts"]
    history = [round(value, 4) if isfinite(value) else None for value in found["history_kg"][:40]]
    notices = [
        "Rules of thumb from a few real parts give the estimates. A real design asks the makers.",
        "The panels follow the Sun, and the shadow is the longest one of the year.",
        "Panels and batteries are as good as new. Real ones lose a few percent every year, so a "
        "real design starts larger.",
        "The air density is a yearly mean. In years of high solar activity it is several times "
        "higher at this height.",
        "Power for spinning up the wheels and for heaters belongs to the other equipment.",
        "The radio works at 10 deg above the horizon with a dish that follows the satellite.",
    ]
    result = {
        "converged": found["converged"],
        "gap_kg": round(found["gap_kg"], 6) if isfinite(found["gap_kg"]) else None,
        "rounds": len(found["history_kg"]) - 1,
        "history_kg": history,
        "frame": "Sun-synchronous circular orbit. Body axes: x forward, y left, z up.",
        "notices": notices,
    }
    if not found["converged"]:
        return result | {"total_kg": None, "parts": None, "loads": None}

    total = found["total_kg"]
    camera_given = design.camera_mass_kg is not None
    power_given = design.camera_power_w is not None
    width, height, span = parts["size"]
    momentum = parts["momentum"]
    antenna_kg = fixed["radio_kg"] - design.radio_mass_kg
    speeds = parts["speeds"]
    heavier = solve(replace(design, camera_mass_kg=fixed["camera_kg"] + 1))
    rows = [
        ("camera", "Camera", fixed["camera_kg"], "input" if camera_given else "estimate"),
        ("radio", "Radio and antenna", fixed["radio_kg"], "estimate"),
        ("array", "Solar panels", fixed["array_kg"], "computed"),
        ("battery", "Battery", fixed["battery_kg"], "computed"),
        ("wheels", "Wheels", parts["wheels"], "estimate"),
        ("tank", "Tank and engine", parts["tank"], "estimate"),
        ("other", "Other equipment", design.other_mass_kg, "input"),
        ("structure", "Frame, heat control, wires", parts["structure"], "estimate"),
        ("margin", "Margin", parts["margin"], "input"),
        ("fuel", "Fuel", parts["fuel"], "computed"),
    ]
    sources = {
        "camera": "input" if power_given else "estimate",
        "radio": "computed",
        "other": "input",
    }
    names = {"camera": "Camera", "radio": "Radio", "other": "Other equipment"}
    loads = [
        {
            "key": key,
            "name": names[key],
            "working_w": round(watts, 2),
            "minutes_per_lap": round(minutes, 2),
            "average_w": round(watts * minutes / fixed["lap_min"], 3),
            "source": sources[key],
        }
        for key, watts, minutes in fixed["loads"]
    ]
    loads.append(
        {
            "key": "margin",
            "name": "Margin",
            "working_w": None,
            "minutes_per_lap": None,
            "average_w": round(fixed["power_margin_w"], 3),
            "source": "input",
        }
    )
    camera = Camera(
        aperture_m=design.mirror_m,
        # Pixels as fine as the mirror: the mirror alone sets the detail.
        focal_length_m=6.5e-6 * design.mirror_m / (1.22 * 550e-9),
    )
    return result | {
        "total_kg": round(total, 3),
        "dry_kg": round(parts["dry"] + parts["margin"], 3),
        "parts": [
            {"key": key, "name": name, "kg": round(kg, 3), "source": source}
            for key, name, kg, source in rows
        ],
        "loads": loads,
        "load_w": round(fixed["load_w"], 3),
        "extra_per_kg": round(heavier["total_kg"] - total, 3) if heavier["converged"] else None,
        "changes": _mass_changes(design, total),
        "antenna_study": _antenna_study(design),
        "camera": {"detail_m": round(float(camera.detail_m(design.altitude_km)), 3)},
        "radio": {
            "rate_mbit_s": round(fixed["radio"]["rate_mbit_s"], 3),
            "transmitter_w": round(fixed["radio"]["radio_w"], 3),
            "gain_dbi": round(fixed["radio"]["gain_dbi"], 2),
            "half_beam_deg": round(fixed["radio"]["half_beam_deg"], 3),
            "distance_km": round(fixed["radio"]["distance_km"], 1),
            "antenna_kg": round(antenna_kg, 3),
        },
        "power": {
            "array_m2": round(fixed["array_m2"], 4),
            "battery_wh": round(fixed["battery_wh"], 2),
            "shadow_min": round(fixed["shadow_min"], 2),
            "lap_min": round(fixed["lap_min"], 2),
        },
        "wheels": {
            "torque_nm": round(parts["torque"], 5),
            "momentum_nms": round(momentum, 4),
            "inertia_kg_m2": round(parts["inertia"], 3),
            "outside_table": not WHEEL_MOMENTUM_NMS[0] <= momentum <= WHEEL_MOMENTUM_NMS[-1],
        },
        "fuel": {
            "drag_m_s": round(speeds["drag"], 2),
            "down_m_s": round(speeds["down"], 2),
            "reserve_m_s": round(speeds["reserve"], 2),
        },
        "size_m": {
            "width": round(width, 4),
            "height": round(height, 4),
            "span": round(span, 4),
            "mirror": design.mirror_m,
            "antenna": design.antenna_m,
        },
    }
