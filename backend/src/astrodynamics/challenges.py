"""Challenges: a clear goal on top of a calculation that already exists.

A challenge fixes some inputs, leaves the others to the reader and judges the result by a few
conditions. Every condition compares one number with one limit, so a page can show how far off the
last try was and what has changed since the one before.

The limits are rules of a game, not requirements of a real mission. Each was set only after a
search had shown that it can be met and that the easy answers fail. ``tests/test_challenges.py``
repeats those searches.
"""

from dataclasses import dataclass
from datetime import date

import numpy as np

from astrodynamics.constants import AU_KM
from astrodynamics.docking import DockingDesign
from astrodynamics.earth_labs import EARTH_MU
from astrodynamics.eclipse_power import illumination
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_network import Station
from astrodynamics.landing_simulator import FlightState, ground_height_m, step_landing
from astrodynamics.lunar_relay import MAX_LAPS, RelayDesign
from astrodynamics.mission import MissionDesign, MissionPlan
from astrodynamics.polar_descent import EARTH_CLEARANCE_DEG, SIDES, earth_above_horizon_deg
from astrodynamics.store import simulate_store


@dataclass(frozen=True)
class Condition:
    """One number against one limit. ``value`` is None when the try never got that far."""

    label: str
    value: float | None
    limit: float
    unit: str
    hint: str
    at_least: bool = False

    @property
    def passed(self) -> bool:
        if self.value is None:
            return False
        return self.value >= self.limit if self.at_least else self.value <= self.limit


def judge(conditions: list[Condition]) -> dict:
    """The conditions as plain data, and whether all of them are met."""
    return {
        "conditions": [
            {
                "label": item.label,
                "value": item.value,
                "limit": item.limit,
                "unit": item.unit,
                "at_least": item.at_least,
                "passed": item.passed,
                "hint": item.hint,
            }
            for item in conditions
        ],
        "passed": all(item.passed for item in conditions),
    }


def _keep_the_rules(design, rules: dict) -> None:
    for name, wanted in rules.items():
        if getattr(design, name) != wanted:
            raise ValidationError(f"This challenge keeps {name} at {wanted}.")


# Connect the Moon

RELAY_RULES = {
    "site_latitude_deg": -89.5,
    "site_longitude_deg": -137.0,
    "site_minimum_elevation_deg": 5.0,
    "start_utc": "2027-01-01T00:00:00Z",
    "duration_days": 28.0,
    "radio": None,
}
STATION_LOWEST_DEG = 10.0
SERVICE_GOAL_PERCENT = 99.0
SILENCE_GOAL_H = 1.0
PARTS_GOAL = 6


def check_relay_rules(design: RelayDesign, stations: list[Station]) -> None:
    """Refuse a design outside the rules before the long calculation starts."""
    _keep_the_rules(design, RELAY_RULES)
    if any(station.minimum_elevation_deg != STATION_LOWEST_DEG for _, station in stations):
        raise ValidationError(
            f"This challenge keeps the lowest angle of every station at {STATION_LOWEST_DEG:g}°."
        )
    if design.duration_s > MAX_LAPS * design.period_s:
        raise ValidationError(
            f"One lap of this orbit takes only {design.period_s / 3600:.1f} hours. The challenge "
            f"lasts {design.duration_days:.0f} days, so use an orbit of at least "
            f"{design.duration_s / MAX_LAPS / 3600:.1f} hours. Higher orbits take longer."
        )


def judge_relays(design: RelayDesign, stations: list[Station], result: dict) -> dict:
    """Contact after the worst breakdown, and the number of relays and stations used for it."""
    broken = result["one_broken"]
    return judge(
        [
            Condition(
                "Contact after any one relay breaks",
                100 * broken["service_fraction"],
                SERVICE_GOAL_PERCENT,
                "%",
                "Read below what causes the silence. Each cause needs a different cure.",
                at_least=True,
            ),
            Condition(
                "Longest silence after a breakdown",
                broken["longest_gap_s"] / 3600,
                SILENCE_GOAL_H,
                "hours",
                "Jump to the longest silence and look at what is missing at that moment.",
            ),
            Condition(
                "Relays and stations together",
                int(design.relays) + len(stations),
                PARTS_GOAL,
                "",
                "Switch off one part at a time to see which one adds least.",
            ),
        ]
    )


# Save the Mars mission

MARS_RULES = {
    "departure_date": date(2033, 5, 26),
    "c3_limit_km2_s2": 12.0,
    "parking_altitude_km": 300.0,
    "specific_impulse_s": 335.0,
    "capture_altitude_km": 300.0,
}
LAUNCH_MASS_KG = 1800.0
SPACECRAFT_GOAL_KG = 680.0


def check_mars_rules(design: MissionDesign) -> None:
    _keep_the_rules(design, MARS_RULES)


def judge_mars(design: MissionDesign, plan: MissionPlan) -> dict:
    """Launch energy, braking fuel and masses of the selected arrival, 30 days behind plan."""
    chosen = plan.selected
    return judge(
        [
            Condition(
                "Launch energy, C₃",
                chosen.candidate.c3_km2_s2,
                design.c3_limit_km2_s2,
                "km²/s²",
                "Another arrival day needs less. Move the arrival window to look further.",
            ),
            Condition(
                "Fuel needed to stop at Mars",
                chosen.propellant_required_kg,
                design.propellant_kg,
                "kg",
                "Arrive on a slower day, or take more fuel.",
            ),
            Condition(
                "Spacecraft without fuel",
                design.dry_mass_kg,
                SPACECRAFT_GOAL_KG,
                "kg",
                "Every kilogram of fuel you do not need can become spacecraft.",
                at_least=True,
            ),
            Condition(
                "Spacecraft and fuel together",
                design.dry_mass_kg + design.propellant_kg,
                LAUNCH_MASS_KG,
                "kg",
                "The rocket carries no more than this.",
            ),
        ]
    )


# Rescue in Orbit

RESCUE_RULES = {
    "station_altitude_km": 420.0,
    "behind_km": 4000.0,
    "contact_speed_m_s": 0.1,
    "mass_kg": 12_000.0,
    "isp_s": 300.0,
}
# An invented breakdown: most panels are dead, and the rest cannot carry what must stay on.
BATTERY_KWH = 40.0
BATTERY_START_KWH = 38.0
PANELS_KW = 5.0
NEED_KW = 6.0
CHARGE_EFFICIENCY = 0.9
CABLE_KW = 9.0  # what the ship can give once it is docked
# The Sun stands 20 deg beside the orbit plane, and 150 deg ahead of the station at the start.
SUN_AHEAD_DEG = 150.0
SUN_BESIDE_DEG = 20.0
AFTER_DOCKING_S = 3 * 3600.0
BATTERY_GOAL_PERCENT = 5.0
RESCUE_FUEL_KG = 170.0
LAST_MINUTES = 10.0
SAFE_STOPS_GOAL = 3


def check_rescue_rules(design: DockingDesign) -> None:
    _keep_the_rules(design, RESCUE_RULES)


def _station_light(seconds, radius_km: float, turn_s: float) -> np.ndarray:
    """Share of the Sun that the station sees. It starts at angle zero of its circular orbit."""
    angle = 2 * np.pi * np.asarray(seconds) / turn_s
    place = radius_km * np.column_stack((np.cos(angle), np.sin(angle), np.zeros(len(angle))))
    ahead, beside = np.radians([SUN_AHEAD_DEG, SUN_BESIDE_DEG])
    direction = [np.cos(beside) * np.cos(ahead), np.cos(beside) * np.sin(ahead), np.sin(beside)]
    return illumination(place, AU_KM * np.array(direction))


def judge_rescue(design: DockingDesign, plan: dict) -> dict:
    """Battery of the station on the clock of the ship, and the judgement of the flight.

    The battery runs through ``simulate_store`` in steps of 10 s from the start of the chase until
    three hours after docking. Energies in kWh, powers in kW.
    """
    dock_s = plan["time_s"][-1]
    turn_s = 2 * np.pi * np.sqrt(plan["station_radius_km"] ** 3 / EARTH_MU)
    edges = np.unique(np.append(np.arange(0, dock_s + AFTER_DOCKING_S, 10.0), dock_s))
    middle = (edges[1:] + edges[:-1]) / 2
    light = _station_light(middle, plan["station_radius_km"], turn_s)
    made = PANELS_KW * light + np.where(middle > dock_s, CABLE_KW, 0.0)
    run = simulate_store(
        edges,
        made / 3600,
        np.full(len(middle), NEED_KW / 3600),
        BATTERY_KWH,
        BATTERY_START_KWH,
        CHARGE_EFFICIENCY,
    )
    until = run.time_s <= dock_s + 1e-6
    lowest = 100 * float(run.level[until].min()) / BATTERY_KWH
    empty = run.first_empty_s()
    last = np.linspace(dock_s - 60 * LAST_MINUTES, dock_s, 601)
    bright = float(np.mean(_station_light(last, plan["station_radius_km"], turn_s)))
    safe = sum(item["clear"] for item in plan["failures"])
    frames = np.array(plan["time_s"])
    shown = np.unique(np.append(np.linspace(0, edges[-1], 361), dock_s))
    return {
        "rescue": {
            "time_h": np.round(shown / 3600, 4).tolist(),
            "battery_percent": np.round(100 * run.level_at(shown) / BATTERY_KWH, 2).tolist(),
            "frame_battery_percent": np.round(100 * run.level_at(frames) / BATTERY_KWH, 2).tolist(),
            "frame_sunlit": (
                _station_light(frames, plan["station_radius_km"], turn_s) > 0.5
            ).tolist(),
            "dock_h": round(dock_s / 3600, 4),
            "empty_h": None if empty is None or empty > dock_s else round(empty / 3600, 4),
        },
        "challenge": judge(
            [
                Condition(
                    "Lowest battery before you dock",
                    lowest,
                    BATTERY_GOAL_PERCENT,
                    "%",
                    "A lower orbit is faster and catches up sooner.",
                    at_least=True,
                ),
                Condition(
                    "Fuel for the whole flight",
                    plan["propellant_kg"],
                    RESCUE_FUEL_KG,
                    "kg",
                    "Every kilometre further down costs fuel. Go only as low as the battery asks.",
                ),
                Condition(
                    "Daylight in the last 10 minutes",
                    LAST_MINUTES * bright,
                    LAST_MINUTES,
                    "minutes",
                    "One kilometre more or less at the start moves the arrival by minutes.",
                    at_least=True,
                ),
                Condition(
                    "Safe places for an engine failure",
                    safe,
                    SAFE_STOPS_GOAL,
                    "of 4",
                    "Make the last stop further away. Then the ship drifts past the station.",
                    at_least=True,
                ),
            ]
        ),
    }


# Land near Shackleton

DISTANCE_GOAL_M = 500.0
HANDS_ON_M = 500.0


def fly_to_shackleton(
    state: FlightState,
    start_utc: str,
    side: str,
    silence_s: float = 0.0,
    helped_s: float = 0.0,
    **controls,
) -> dict:
    """One step of the landing simulator that also follows the view of the Earth.

    ``silence_s`` and ``helped_s`` are the running totals that the last answer returned: seconds
    without a view of the Earth, and seconds in which the autopilot flew below ``HANDS_ON_M``
    above the ground. Like the flight state they travel with every call, so nothing is stored.
    """
    if side not in SIDES:
        raise ValidationError(f"Come in over the {' or the '.join(SIDES)} side.")
    totals = (silence_s, helped_s)
    if not all(np.isfinite(value) and value >= 0 for value in totals):
        raise ValidationError("The running totals must be zero or more seconds.")
    answer = step_landing(state, **controls)
    track = answer["track"]
    time, x, height = (
        np.array([item[key] for item in track]) for key in ("elapsed_s", "downrange_m", "height_m")
    )
    above = earth_above_horizon_deg(start_utc, x, height, side)
    hidden, step = above < EARTH_CLEARANCE_DEG, np.diff(time)
    low = height - ground_height_m(x) < HANDS_ON_M
    silence_s += float(step[hidden[:-1]].sum())
    if controls.get("autopilot"):
        helped_s += float(step[low[:-1]].sum())
    verdict, over = answer["verdict"], answer["status"] != "flying"
    return answer | {
        "challenge": {
            "contact": not bool(hidden[-1]),
            "earth_above_horizon_deg": round(float(above[-1]), 2),
            "silence_s": round(silence_s, 3),
            "helped_s": round(helped_s, 3),
            "judgement": _judge_landing(verdict, silence_s, helped_s) if over else None,
        }
    }


def _judge_landing(verdict: dict | None, silence_s: float, helped_s: float) -> dict:
    checks = verdict["checks"] if verdict else []
    return judge(
        [
            Condition(
                "Safe touchdown checks",
                sum(row["passed"] for row in checks),
                4,
                "of 4",
                "Come down slower, stop the sideways motion and stand upright.",
                at_least=True,
            ),
            Condition(
                "Distance from the goal",
                verdict["distance_from_site_m"] if verdict else None,
                DISTANCE_GOAL_M,
                "m",
                "Brake a little later to fly farther, or a little earlier to stop sooner.",
            ),
            Condition(
                "Time without a view of the Earth",
                silence_s,
                0.0,
                "s",
                "Choose a day and a side on which both lines stay above the limit.",
            ),
            Condition(
                f"Autopilot in the last {HANDS_ON_M:.0f} m",
                helped_s,
                0.0,
                "s",
                "Let the autopilot brake from orbit, then switch it off in time.",
            ),
        ]
    )
