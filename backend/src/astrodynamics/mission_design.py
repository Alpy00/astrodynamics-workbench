"""Whole missions: what a mission must do, what a design gives, and what is left over.

Two missions join the calculations of other modules. No new physics is added here.

``watch``: a satellite photographs one place on the Earth.
    antenna, transmitter -> speed of the download (``link_budget``)
    orbit, camera, stations, speed -> pictures, memory, way home (``earth_observation``)
    camera, radio, power, fuel -> mass (``spacecraft_budget``)
``contact``: a team on the Moon talks to the Earth through relays (``lunar_relay``).
    antenna, transmitter, speed -> how far the team's radio reaches
    orbits, stations -> contact, silence, and the same with one relay broken

Every requirement ends in one of three states: ``met``, ``broken`` or ``unknown``. A number that
could not be calculated is ``unknown`` and never ``met``. A mission works only if every requirement
is ``met``. A wait that was still going on when the study ended is a lower bound: it can break a
requirement, but it never confirms one.

Units: km, kg, W, m, days, hours, deg; data in Gbit and Mbit/s (watch) or kbit/s (contact).
"""

from collections.abc import Callable
from dataclasses import asdict, dataclass, field, fields, replace
from functools import lru_cache
from itertools import combinations, product

import numpy as np

from astrodynamics.constants import DAY_S
from astrodynamics.earth_observation import (
    FASTEST_DOWNLOAD_MBIT_S,
    Camera,
    ObservationDesign,
    analyze_observation,
    observe,
    orbit_passes,
)
from astrodynamics.exceptions import AstrodynamicsError, ValidationError
from astrodynamics.ground_network import MAX_STATIONS, Station
from astrodynamics.ground_tracks import GroundStation
from astrodynamics.link_budget import LIGHT_SPEED_KM_S, decibel
from astrodynamics.lunar_relay import (
    REASONS,
    RelayDesign,
    RelayRadio,
    Scene,
    analyze_lunar_relay,
    contact_legs,
    in_reach,
    serve_with,
)
from astrodynamics.spacecraft_budget import (
    LOWEST_ELEVATION_DEG,
    BudgetDesign,
    analyze_budget,
    solve,
    transmitter_power_w,
)
from astrodynamics.sun_earth_moon import MOON_RADIUS_KM
from astrodynamics.windows import overlap_windows, total_seconds

WATCH_DAYS = 30.0
# Pictures of the study that are still on board at its end are followed up to this day.
FOLLOW_DAYS = 60.0
WATCH_START = "2027-06-01T00:00:00Z"
CONTACT_DAYS = 28.0
CONTACT_START = "2027-01-01T00:00:00Z"
PIXEL_UM = 6.5
WAVELENGTH_NM = 550.0
ANTENNA_EFFICIENCY = 0.55
STATES = ("met", "broken", "unknown")


# What every mission shares ---------------------------------------------------------------------


@dataclass(frozen=True)
class Requirement:
    """One line of the table.

    ``never`` marks a result that never comes, whatever the number says. ``open`` marks one that was
    still growing when the study ended, so the true value is at least as large. Such a number can
    miss an upper limit, but it cannot prove that the limit holds.
    """

    key: str
    label: str
    goal: float
    result: float | None
    unit: str
    at_least: bool = False
    why: str = ""
    never: bool = False
    open: bool = False

    @property
    def margin(self) -> float | None:
        """What is left before the goal is missed. Negative: this much is missing."""
        if self.result is None or not np.isfinite(self.result):
            return None
        return self.result - self.goal if self.at_least else self.goal - self.result

    @property
    def state(self) -> str:
        if self.never:
            return "broken"
        if self.margin is None:
            return "unknown"
        # An open result only grows. It settles an upper limit that it breaks, or a lower one
        # that it has reached.
        if self.open and (self.margin >= 0) != self.at_least:
            return "unknown"
        return "met" if self.margin >= 0 else "broken"

    @property
    def shortfall(self) -> float:
        """Missing part as a share of the goal, for ranking. Unknown and never count as 1."""
        if self.state == "met":
            return 0.0
        if self.never or self.state == "unknown":
            return 1.0
        return min(1.0, -self.margin / max(abs(self.goal), 1e-9))

    def as_data(self) -> dict:
        return {
            "key": self.key,
            "label": self.label,
            "goal": self.goal,
            "result": None if self.margin is None else round(float(self.result), 4),
            "margin": None if self.margin is None else round(float(self.margin), 4),
            "unit": self.unit,
            "at_least": self.at_least,
            "state": self.state,
            "never": self.never,
            "open": self.open,
            "why": self.why,
        }


def judge_mission(requirements: list[Requirement]) -> dict:
    """The table, and whether the mission works. Unknown is not a pass."""
    states = [item.state for item in requirements]
    return {
        "requirements": [item.as_data() for item in requirements],
        "met": states.count("met"),
        "unknown": states.count("unknown"),
        "works": bool(states) and all(state == "met" for state in states),
    }


def _attempt(calculate: Callable[[], dict]) -> tuple[dict | None, str]:
    """A calculation that fails takes only its own requirements with it."""
    try:
        return calculate(), ""
    except AstrodynamicsError as error:
        return None, str(error)


def _check(design, limits) -> None:
    for label, name, low, high in limits:
        value = getattr(design, name)
        if not np.isfinite(value) or not low <= value <= high:
            raise ValidationError(f"{label} must be between {low:g} and {high:g}.")


def _check_goals(goals, limits) -> None:
    if all(getattr(goals, item.name) is None for item in fields(goals)):
        raise ValidationError("Write at least one requirement.")
    for label, name, low, high in limits:
        value = getattr(goals, name)
        if value is not None and (not np.isfinite(value) or not low <= value <= high):
            raise ValidationError(f"{label} must be between {low:g} and {high:g}.")


def _check_stations(stations: tuple[Station, ...]) -> None:
    if len(stations) > MAX_STATIONS:
        raise ValidationError(f"Choose up to {MAX_STATIONS} stations.")
    for _, station in stations:
        station.validate()


def antenna_gain_dbi(width_m: float, frequency_ghz: float) -> float:
    """Gain of a round dish, eff (pi d / wavelength)^2, in dB over an even radiator."""
    wavelength_m = LIGHT_SPEED_KM_S / frequency_ghz / 1e6
    return float(decibel(ANTENNA_EFFICIENCY * (np.pi * width_m / wavelength_m) ** 2))


def _link(key: str, label: str, value: float | None, unit: str, feeds: tuple[str, ...]) -> dict:
    """A number on the way from the design to the requirements ``feeds``."""
    return {
        "key": key,
        "label": label,
        "value": None if value is None else float(f"{value:.6g}"),
        "unit": unit,
        "feeds": list(feeds),
    }


# Mission 1: watch one place on the Earth --------------------------------------------------------


@dataclass(frozen=True)
class WatchDesign:
    """A sun-synchronous satellite. The transmitter power is given, so the antenna sets the speed.

    The pixels are as fine as the mirror allows, so the mirror alone sets the detail. Everything
    that is not listed here keeps the default of ``BudgetDesign``.
    """

    altitude_km: float = 510.0
    crossing_hour: float = 10.5
    max_look_deg: float = 30.0
    mirror_m: float = 0.35
    other_minutes: float = 1.5  # pictures for others, per lap
    antenna_m: float = 0.2
    transmitter_w: float = 0.5
    memory_gbit: float = 1000.0
    years: float = 5.0

    def validate(self) -> None:
        _check(
            self,
            (
                ("Height of the orbit (km)", "altitude_km", 300, 1000),
                ("Crossing time (h)", "crossing_hour", 0, 24),
                ("Side look (deg)", "max_look_deg", 1, 45),
                ("Mirror (m)", "mirror_m", 0.05, 1.5),
                ("Other pictures (minutes per lap)", "other_minutes", 0, 20),
                ("Antenna (m)", "antenna_m", 0.05, 3),
                ("Transmitter (W)", "transmitter_w", 0.01, 500),
                ("Memory (Gbit)", "memory_gbit", 1, 1e5),
                ("Years", "years", 0, 15),
            ),
        )


@dataclass(frozen=True)
class WatchGoals:
    """What the mission must do. ``None`` leaves a requirement out."""

    longest_wait_days: float | None = 6.0
    detail_m: float | None = 1.5
    arrival_hours: float | None = 3.0
    mass_kg: float | None = 200.0

    def validate(self) -> None:
        _check_goals(
            self,
            (
                ("Longest wait (days)", "longest_wait_days", 0.05, WATCH_DAYS),
                ("Detail (m)", "detail_m", 0.05, 1000),
                ("Way to the ground (hours)", "arrival_hours", 0.05, 720),
                ("Mass (kg)", "mass_kg", 1, 1e5),
            ),
        )


ISTANBUL = GroundStation(41.01, 28.98, 0.0, LOWEST_ELEVATION_DEG)
SVALBARD = GroundStation(78.22, 15.65, 0.0, LOWEST_ELEVATION_DEG)


@dataclass(frozen=True)
class WatchMission:
    design: WatchDesign = field(default=WatchDesign())
    goals: WatchGoals = field(default=WatchGoals())
    place_name: str = "Istanbul"
    place: GroundStation = field(default=ISTANBUL)
    stations: tuple[Station, ...] = (("Svalbard, Norway", SVALBARD),)

    def validate(self) -> None:
        self.design.validate()
        self.goals.validate()
        self.place.validate()
        _check_stations(self.stations)
        # The speed of the download is worked out for this angle.
        if any(item.minimum_elevation_deg < LOWEST_ELEVATION_DEG for _, item in self.stations):
            raise ValidationError(
                f"Stations of this mission work from {LOWEST_ELEVATION_DEG:g} deg above the "
                "horizon."
            )


def link_mbit_s(design: WatchDesign) -> float:
    """Speed that the link alone would allow 10 deg above the horizon."""
    asked = BudgetDesign(
        altitude_km=design.altitude_km, antenna_m=design.antenna_m, data_gbit_day=1.0
    )
    # The power grows in step with the speed.
    link = transmitter_power_w(asked)
    return link["rate_mbit_s"] * design.transmitter_w / link["radio_w"]


def download_mbit_s(design: WatchDesign) -> float:
    """Speed that the mission sends with. Pictures, memory and mass all use this one number."""
    return min(FASTEST_DOWNLOAD_MBIT_S, link_mbit_s(design))


def _observation(mission: WatchMission) -> ObservationDesign:
    design = mission.design
    return ObservationDesign(
        epoch_utc=WATCH_START,
        days=WATCH_DAYS,
        altitude_km=design.altitude_km,
        crossing_hour=design.crossing_hour,
        place=mission.place,
        max_look_deg=design.max_look_deg,
        camera=Camera(
            focal_length_m=PIXEL_UM * 1e-6 * design.mirror_m / (1.22 * WAVELENGTH_NM * 1e-9),
            aperture_m=design.mirror_m,
            pixel_um=PIXEL_UM,
            wavelength_nm=WAVELENGTH_NM,
        ),
        other_minutes=design.other_minutes,
        memory_gbit=design.memory_gbit,
        downlink_mbit_s=download_mbit_s(design),
        stations=mission.stations,
    )


def _watch_pictures(mission: WatchMission, orbits: dict | None = None) -> dict:
    """What the camera and the radio achieve together.

    ``orbits`` keeps the passes of one orbit by length of the study, for a search.
    """
    study, orbits = _observation(mission), {} if orbits is None else orbits

    def follow(design: ObservationDesign):
        design.validate()
        if design.days not in orbits:
            orbits[design.days] = orbit_passes(design)
        return observe(design, orbits[design.days])

    seen = follow(study)
    end = study.duration_s
    pictures = seen.pictures(study)
    home = [item for item in pictures if item["state"] == "delivered"]
    chances = np.array([item["time_s"] for item in pictures])
    marks = np.array([item["time_s"] for item in home])
    distance = seen.passes["distance"][seen.lit]
    elevation = seen.passes["elevation"][seen.lit]
    detail = [
        float(study.camera.detail_m(distance[index], elevation[index]))
        for index, item in enumerate(pictures)
        if item["state"] == "delivered"
    ]

    def longest(moments) -> tuple[float, bool]:
        """Days without a picture, and whether they touch the start or the end of the study."""
        waits = np.diff(np.concatenate([[0.0], np.sort(moments), [end]]))
        worst = int(np.argmax(waits))
        return float(waits[worst]) / DAY_S, worst in (0, len(waits) - 1)

    # The memory sends the oldest data first, so later pictures do not delay the earlier ones.
    followed, contacts, last = pictures, seen.contact, end
    if any(item["state"] == "taken" for item in pictures):
        longer = replace(study, days=FOLLOW_DAYS)
        later = follow(longer)
        followed = [item for item in later.pictures(longer) if item["time_s"] < end]
        contacts, last = later.contact, longer.duration_s
    ways = [item["arrives_s"] / 3600 for item in followed if item["state"] == "delivered"]
    wait_days, wait_open = longest(marks)
    on_minutes = total_seconds(seen.camera_on) / 60
    contact_s = total_seconds(seen.contact)
    return {
        "speed_mbit_s": study.downlink_mbit_s,
        "contact_min_day": contact_s / 60 / WATCH_DAYS,
        "camera_min_lap": on_minutes / (study.lap_rate * end / (2 * np.pi)),
        "made_gbit_day": seen.run.made / 1e9 / WATCH_DAYS,
        "room_gbit_day": contact_s * study.downlink_mbit_s / 1e3 / WATCH_DAYS,
        "lost_gbit_day": float(seen.run.lost[-1]) / 1e9 / WATCH_DAYS,
        "chances": len(pictures),
        "home": len(home),
        "lost": sum(item["state"] == "lost" for item in pictures),
        # From a picture to the next pass over a station, without any queue.
        "next_station_h": _next_contact_h(chances, contacts),
        # Pictures of the study that never came home while it was followed, and how long the
        # oldest one had waited by then.
        "waiting_h": max(
            ((last - item["time_s"]) / 3600 for item in followed if item["state"] == "taken"),
            default=0.0,
        ),
        "wait_days": wait_days,
        "wait_open": wait_open,
        "wait_without_radio_days": longest(chances)[0],
        "way_h": max(ways, default=None),
        "detail_m": max(detail, default=None),
        "straight_detail_m": float(study.camera.detail_m(study.altitude_km)),
    }


def _next_contact_h(moments: np.ndarray, contact: list) -> float | None:
    """Longest time from a moment to the start of the next contact, 0 inside one."""
    ends = np.array([end for _, end in contact])
    found = []
    for moment in moments:
        index = int(np.searchsorted(ends, moment))
        if index < len(contact):
            found.append(max(0.0, contact[index][0] - moment) / 3600)
    return max(found, default=None)


def _watch_budget(design: WatchDesign, seen: dict | None) -> BudgetDesign:
    """The satellite that carries this camera and radio. Unlisted inputs keep their defaults."""
    # The radio works whenever a station sees the satellite, at the power that is given.
    contact = max(1.0, seen["contact_min_day"]) if seen else BudgetDesign.contact_minutes_day
    minutes = seen["camera_min_lap"] if seen else design.other_minutes
    return BudgetDesign(
        altitude_km=design.altitude_km,
        crossing_hour=design.crossing_hour,
        years=design.years,
        mirror_m=design.mirror_m,
        camera_minutes=minutes,
        data_gbit_day=download_mbit_s(design) * contact * 60 / 1e3,
        contact_minutes_day=contact,
        transmitter_w=design.transmitter_w,
        antenna_m=design.antenna_m,
    )


def _watch_table(mission: WatchMission, seen, seen_error, mass, mass_error) -> list[Requirement]:
    """``seen`` from ``_watch_pictures``; ``mass`` with ``total_kg`` and the heaviest part."""
    goals, found = mission.goals, []
    behind = seen is not None and seen["made_gbit_day"] > seen["room_gbit_day"] * (1 + 1e-9)
    if behind:
        radio = (
            f"The camera makes {seen['made_gbit_day']:,.0f} Gbit a day, but the radio can send "
            f"only {seen['room_gbit_day']:,.0f}."
        )
    if goals.longest_wait_days is not None:
        goal, result, why = goals.longest_wait_days, None, seen_error
        never = still_open = False
        if seen:
            result, still_open = seen["wait_days"], seen["wait_open"]
            missing = seen["chances"] - seen["home"]
            if not mission.stations:
                never, why = True, "There is no ground station, so no picture arrives."
            elif not seen["chances"]:
                why = (
                    "In these 30 days the satellite never passes the place in daylight and within "
                    "its side look."
                )
            elif result <= goal and not seen["home"]:
                why = "No picture reaches the ground in 30 days. Nobody knows how long it takes."
            elif result <= goal and still_open:
                why = (
                    "The longest wait touches the start or the end of the 30 days, so it may be "
                    "longer than this."
                )
            elif result <= goal:
                why = f"{seen['home']} of {seen['chances']} pictures reach the ground in 30 days."
            elif seen["wait_without_radio_days"] <= goal:
                why = (
                    f"The passes come often enough, but {missing} pictures do not arrive within "
                    "the 30 days. "
                ) + (radio if behind else "They wait for a station.")
            else:
                why = (
                    "The passes themselves are too rare. A wider side look or another height "
                    "changes that, a better radio does not."
                )
        found.append(
            Requirement(
                "longest_wait_days",
                "Longest wait for a new picture",
                goal,
                result,
                "days",
                why=why,
                never=never,
                open=still_open,
            )
        )
    if goals.detail_m is not None:
        goal, result, why = goals.detail_m, None, seen_error
        if seen:
            result = seen["detail_m"]
            if result is None:
                why = "No picture reaches the ground, so there is no detail to judge."
            elif result <= goal:
                why = "This is the least sharp picture that arrives."
            elif seen["straight_detail_m"] <= goal:
                why = (
                    f"Straight down it is {seen['straight_detail_m']:.2f} m. Looking to the side "
                    "makes the distance longer and the picture less sharp."
                )
            else:
                why = "The mirror is too small for this height, even straight down."
        found.append(
            Requirement("detail_m", "Smallest detail in every picture", goal, result, "m", why=why)
        )
    if goals.arrival_hours is not None:
        goal, result, why = goals.arrival_hours, None, seen_error
        never = still_open = False
        if seen:
            result = seen["way_h"]
            if not seen["chances"]:
                why = "There is no picture to send."
            elif not mission.stations:
                result, never, why = None, True, "There is no ground station."
            elif seen["lost"]:
                result, never = None, True
                why = (radio + " " if behind else "") + (
                    f"The memory is full, and {seen['lost']} of {seen['chances']} pictures "
                    "are lost."
                )
            elif seen["waiting_h"]:
                result, still_open = max(seen["waiting_h"], result or 0.0), True
                why = (radio + " " if behind else "") + (
                    f"A picture of these 30 days is still on board on day {FOLLOW_DAYS:g}."
                )
            elif result <= goal:
                why = "This is the longest way of a picture from the camera to a station."
            elif behind:
                why = radio + " Pictures queue up on board."
            elif seen["next_station_h"] <= goal:
                why = (
                    f"A station comes into view after {seen['next_station_h']:.1f} h at most, but "
                    "the picture then waits behind older ones. A faster radio empties the queue."
                )
            else:
                why = "The next station comes too late. One more station shortens the way."
        found.append(
            Requirement(
                "arrival_hours",
                "Slowest picture to reach the ground",
                goal,
                result,
                "h",
                why=why,
                never=never,
                open=still_open,
            )
        )
    if goals.mass_kg is not None:
        goal, result, why = goals.mass_kg, None, mass_error
        if mass:
            result = mass["total_kg"]
            if result is None:
                why = (
                    "No satellite fits: every added kilogram needs more than a kilogram of frame, "
                    "wheels and fuel."
                )
            else:
                why = f"The heaviest part is the {mass['heaviest']} with {mass['part_kg']:,.0f} kg."
        found.append(Requirement("mass_kg", "Mass at launch", goal, result, "kg", why=why))
    return found


HEAVY_NAMES = {
    "camera": "camera",
    "radio": "radio with its antenna",
    "array": "set of solar panels",
    "battery": "battery",
    "wheels": "set of wheels",
    "tank": "tank",
    "other": "other equipment",
    "structure": "frame",
    "fuel": "fuel",
}


def _heaviest(parts: dict[str, float]) -> dict:
    key = max((key for key in parts if key in HEAVY_NAMES), key=parts.get)
    return {"heaviest": HEAVY_NAMES[key], "part_kg": parts[key]}


@lru_cache(maxsize=32)
def analyze_watch(mission: WatchMission) -> dict:
    """One design against the requirements, with the numbers in between. Cached; do not change."""
    mission.validate()
    design = mission.design
    seen, seen_error = _attempt(lambda: _watch_pictures(mission))
    budget, budget_error = _attempt(lambda: analyze_budget(_watch_budget(design, seen)))
    mass = None
    if budget:
        mass = {"total_kg": budget["total_kg"]}
        if budget["converged"]:
            mass |= _heaviest({item["key"]: item["kg"] for item in budget["parts"]})
    scene, _ = _attempt(lambda: analyze_observation(_observation(mission)))
    pictures = ("longest_wait_days", "arrival_hours")
    get = (seen or {}).get
    parts = {item["key"]: item["kg"] for item in (budget or {}).get("parts") or []}
    chain = [
        _link("speed", "Download speed", get("speed_mbit_s"), "Mbit/s", pictures),
        _link(
            "contact", "Time with a station in view", get("contact_min_day"), "min a day", pictures
        ),
        _link("room", "Data the radio can send", get("room_gbit_day"), "Gbit a day", pictures),
        _link("made", "Data the camera makes", get("made_gbit_day"), "Gbit a day", pictures),
        _link("lost", "Data lost to a full memory", get("lost_gbit_day"), "Gbit a day", pictures),
        _link("chances", "Chances to take a picture", get("chances"), "in 30 days", pictures[:1]),
        _link("home", "Pictures that arrive", get("home"), "in 30 days", pictures[:1]),
        _link("straight", "Detail straight down", get("straight_detail_m"), "m", ("detail_m",)),
        _link("camera", "Camera", parts.get("camera"), "kg", ("mass_kg",)),
        _link("power", "Panels and battery", _sum(parts, "array", "battery"), "kg", ("mass_kg",)),
        _link("fuel", "Fuel", parts.get("fuel"), "kg", ("mass_kg",)),
    ]
    return {
        "mission": "watch",
        "design": asdict(design),
        **judge_mission(_watch_table(mission, seen, seen_error, mass, budget_error)),
        "chain": chain,
        "observation": scene,
        "budget": budget,
        "notices": [
            "Clouds are left out. In reality many of these pictures would show only clouds.",
            "The study covers 30 days from 1 June 2027. In winter the Sun stands lower. Pictures "
            "that are still on board when they end are followed until they arrive.",
            *_fastest_notice(design),
            "The satellite turns 60 deg in 40 s, carries 20 kg of other equipment and keeps the "
            "margins of the Spacecraft budget module.",
            "Stations have a 3.7 m dish and see the satellite from 10 deg above the horizon. The "
            "speed is the one for that angle, for the whole pass.",
            "Masses of the camera, wheels and frame are rules of thumb from a few real parts.",
        ],
    }


def _fastest_notice(design: WatchDesign) -> list[str]:
    """Says so when the link could carry more than the study counts."""
    found, error = _attempt(lambda: {"speed": link_mbit_s(design)})
    if error or found["speed"] <= FASTEST_DOWNLOAD_MBIT_S:
        return []
    return [
        f"The link could carry {found['speed']:,.0f} Mbit/s. The mission counts "
        f"{FASTEST_DOWNLOAD_MBIT_S:,.0f} Mbit/s, the most that this model allows. The transmitter "
        "still draws its full power."
    ]


def _sum(parts: dict, *keys: str) -> float | None:
    return sum(parts[key] for key in keys) if all(key in parts for key in keys) else None


# Mission 2: contact with the south pole of the Moon ---------------------------------------------


@dataclass(frozen=True)
class ContactDesign:
    """Relays spread evenly over one frozen orbit, and the radio of the team below."""

    relays: int = 3
    perilune_altitude_km: float = 879.2
    apolune_altitude_km: float = 8728.8
    inclination_deg: float = 56.2
    antenna_m: float = 0.3
    transmitter_w: float = 10.0
    speed_kbit_s: float = 300.0

    def validate(self) -> None:
        _check(
            self,
            (
                ("Relays", "relays", 1, 6),
                ("Lowest point (km)", "perilune_altitude_km", 50, 20_000),
                ("Highest point (km)", "apolune_altitude_km", 50, 20_000),
                ("Tilt of the orbit (deg)", "inclination_deg", 0, 180),
                ("Antenna (m)", "antenna_m", 0.05, 5),
                ("Transmitter (W)", "transmitter_w", 0.01, 1000),
                ("Speed (kbit/s)", "speed_kbit_s", 0.01, 1e6),
            ),
        )
        if self.apolune_altitude_km < self.perilune_altitude_km:
            raise ValidationError("The highest point must not lie below the lowest point.")


@dataclass(frozen=True)
class ContactGoals:
    contact_percent: float | None = 90.0
    longest_silence_h: float | None = 5.0
    broken_silence_h: float | None = 8.0
    data_gbit_day: float | None = 20.0
    relays: float | None = 3.0

    def validate(self) -> None:
        _check_goals(
            self,
            (
                ("Time in contact (%)", "contact_percent", 0.1, 100),
                ("Longest silence (hours)", "longest_silence_h", 0.05, CONTACT_DAYS * 24),
                ("Silence after a failure (hours)", "broken_silence_h", 0.05, CONTACT_DAYS * 24),
                ("Data per day (Gbit)", "data_gbit_day", 0.001, 1e5),
                ("Relays", "relays", 1, 6),
            ),
        )


LOS_ANGELES = GroundStation(34.05, -118.24, 0.0, LOWEST_ELEVATION_DEG)
SYDNEY = GroundStation(-33.87, 151.21, 0.0, LOWEST_ELEVATION_DEG)


@dataclass(frozen=True)
class ContactMission:
    design: ContactDesign = field(default=ContactDesign())
    goals: ContactGoals = field(default=ContactGoals())
    # Mean-Earth axes of the Moon. The height is not used, the last number is the lowest angle.
    place_name: str = "Lunar south pole"
    latitude_deg: float = -89.5
    longitude_deg: float = -137.0
    stations: tuple[Station, ...] = (
        ("Istanbul", ISTANBUL),
        ("Los Angeles", LOS_ANGELES),
        ("Sydney", SYDNEY),
    )

    def validate(self) -> None:
        self.design.validate()
        self.goals.validate()
        self.relay_design().validate()
        _check_stations(self.stations)

    def radio(self) -> RelayRadio:
        design, base = self.design, RelayRadio()
        gain = antenna_gain_dbi(design.antenna_m, base.frequency_ghz)
        return replace(
            base,
            eirp_dbw=float(decibel(design.transmitter_w)) + gain,
            data_rate_bps=design.speed_kbit_s * 1e3,
        )

    def relay_design(self) -> RelayDesign:
        design = self.design
        return RelayDesign(
            site_latitude_deg=self.latitude_deg,
            site_longitude_deg=self.longitude_deg,
            relays=int(design.relays),
            perilune_altitude_km=design.perilune_altitude_km,
            apolune_altitude_km=design.apolune_altitude_km,
            inclination_deg=design.inclination_deg,
            start_utc=CONTACT_START,
            duration_days=CONTACT_DAYS,
            radio=self.radio(),
        )


def _missing(service: dict, end: float) -> str | None:
    """What is missing during most of the longest silence."""
    gap = service["longest_gap"]
    if gap is None:
        return None
    whole = [(gap["start_s"], gap["end_s"])]
    shares = dict.fromkeys(REASONS, 0.0)
    for start, stop, why in service["silence"]:
        shares[why] += total_seconds(overlap_windows([(start, stop)], whole, end))
    return max(shares, key=shares.get)


def _still_open(service: dict) -> bool:
    """Whether the longest silence touches the start or the end of the study."""
    return service["longest_gap"] is not None and service["longest_gap"]["open"]


def _contact_numbers(
    mission: ContactMission, full: dict, fewer: list[dict], highest_km: float
) -> dict:
    """``full`` is the service of all relays, ``fewer`` has one entry per broken relay."""
    end = CONTACT_DAYS * DAY_S
    worst = max(fewer, key=lambda item: item["longest_gap_s"])
    lost = {key: 100 * value / end for key, value in full["reasons_s"].items()}
    share = full["service_fraction"]
    return {
        "contact_percent": 100 * share,
        "silence_h": full["longest_gap_s"] / 3600,
        "silence_open": _still_open(full),
        "silence_reason": _missing(full, end),
        "lost_percent": lost,
        "broken_silence_h": worst["longest_gap_s"] / 3600,
        "broken_open": _still_open(worst),
        "broken_reason": _missing(worst, end),
        "data_gbit_day": share * DAY_S * mission.design.speed_kbit_s / 1e6,
        "above_percent": 100 - lost["relay"],
        "reached_percent": 100 - lost["relay"] - lost["signal"],
        "reach_km": mission.radio().reach_km,
        "highest_km": highest_km,
    }


def _contact_table(mission: ContactMission, seen: dict | None, error: str) -> list[Requirement]:
    goals, found = mission.goals, []

    def because(reason: str | None) -> str:
        if reason == "signal":
            return (
                f"The team's radio reaches {seen['reach_km']:,.0f} km, but a relay is up to "
                f"{seen['highest_km']:,.0f} km high. Far relays do not hear the team."
            )
        return {
            "relay": "No relay stands high enough above the team.",
            "moon": "The Moon itself stands between the relays and the Earth.",
            "station": "The Earth has turned all stations away from the Moon.",
            None: "",
        }[reason]

    if goals.contact_percent is not None:
        result, why = None, error
        if seen:
            result = seen["contact_percent"]
            lost = seen["lost_percent"]
            why = because(max(lost, key=lost.get)) if result < 100 else "There is always contact."
            if result < 100:
                why = f"Largest loss, {max(lost.values()):.1f}% of the time: " + why
        found.append(
            Requirement(
                "contact_percent",
                "Time in contact",
                goals.contact_percent,
                result,
                "%",
                at_least=True,
                why=why,
            )
        )
    edge = (
        " This silence touches the start or the end of the 28 days, so it may be longer than this."
    )
    if goals.longest_silence_h is not None:
        why = error
        if seen:
            why = because(seen["silence_reason"]) + (edge if seen["silence_open"] else "")
        found.append(
            Requirement(
                "longest_silence_h",
                "Longest silence",
                goals.longest_silence_h,
                seen["silence_h"] if seen else None,
                "h",
                why=why,
                open=bool(seen and seen["silence_open"]),
            )
        )
    if goals.broken_silence_h is not None:
        why = error
        if seen:
            why = because(seen["broken_reason"]) + (edge if seen["broken_open"] else "")
            if mission.design.relays == 1:
                why = "The only relay is broken, so nobody hears the team."
        found.append(
            Requirement(
                "broken_silence_h",
                "Longest silence with one relay broken",
                goals.broken_silence_h,
                seen["broken_silence_h"] if seen else None,
                "h",
                why=why,
                never=bool(seen and mission.design.relays == 1),
                open=bool(seen and seen["broken_open"]),
            )
        )
    if goals.data_gbit_day is not None:
        why = error
        if seen:
            why = (
                f"{mission.design.speed_kbit_s:,.0f} kbit/s during "
                f"{seen['contact_percent']:.1f}% of the day."
            )
        found.append(
            Requirement(
                "data_gbit_day",
                "Data sent home per day",
                goals.data_gbit_day,
                seen["data_gbit_day"] if seen else None,
                "Gbit",
                at_least=True,
                why=why,
            )
        )
    if goals.relays is not None:
        found.append(
            Requirement(
                "relays",
                "Relays to build and launch",
                goals.relays,
                float(mission.design.relays),
                "",
                why="Every relay costs a satellite and a share of a launch.",
            )
        )
    return found


@lru_cache(maxsize=32)
def analyze_contact(mission: ContactMission) -> dict:
    """One design against the requirements, with the numbers in between. Cached; do not change."""
    mission.validate()

    def study() -> dict:
        if not mission.stations:
            raise ValidationError("Choose at least one station on the Earth.")
        return analyze_lunar_relay(mission.relay_design(), list(mission.stations))

    relay, error = _attempt(study)
    seen = None
    if relay:
        size = int(mission.design.relays) - 1
        fewer = [item for item in relay["networks"] if len(item["relays"]) == size]
        seen = _contact_numbers(mission, relay["networks"][-1], fewer, relay["orbit"]["highest_km"])
    get = (seen or {}).get
    contact = ("contact_percent", "longest_silence_h", "broken_silence_h", "data_gbit_day")
    chain = [
        _link("reach", "Reach of the team's radio", mission.radio().reach_km, "km", contact),
        _link("highest", "Highest point of a relay", get("highest_km"), "km", contact),
        _link("above", "A relay above the team", get("above_percent"), "% of the time", contact),
        _link("reached", "and close enough", get("reached_percent"), "% of the time", contact),
        _link(
            "earth",
            "A station sees the Moon",
            100 * relay["moon_up_fraction"] if relay else None,
            "% of the time",
            contact,
        ),
        _link("contact", "All of it at once", get("contact_percent"), "% of the time", contact),
        _link("speed", "Speed", mission.design.speed_kbit_s, "kbit/s", ("data_gbit_day",)),
    ]
    return {
        "mission": "contact",
        "design": asdict(mission.design),
        **judge_mission(_contact_table(mission, seen, error)),
        "chain": chain,
        "relay": relay,
        "notices": [
            "The study covers 28 days from 1 January 2027, one full round of the Moon.",
            "The Moon is a smooth ball. A relay must stand 5 deg above the team's horizon, which "
            "leaves room for low hills.",
            "The team's dish follows the relay. The relay hears like the published S-band "
            "receiver of Lunar Pathfinder.",
            "The way from a relay to the Earth is taken to be strong enough.",
            "The number of relays stands for the cost. Their mass is not calculated.",
        ],
    }


# Find the best: try every design of a small range ------------------------------------------------

WATCH_RANGE = {
    "altitude_km": (450.0, 500.0, 550.0, 600.0, 650.0, 700.0),
    "mirror_m": (0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.6),
    "antenna_m": (0.1, 0.15, 0.2, 0.3, 0.4, 0.5),
}
CONTACT_RANGE = {
    "relays": (1, 2, 3, 4),
    "antenna_m": (0.1, 0.15, 0.2, 0.3, 0.4, 0.5),
    "speed_kbit_s": (100.0, 200.0, 300.0, 500.0, 1000.0),
}


def _values(ranges: dict, design) -> dict[str, list]:
    """The fixed range and the present value, so that the best is never worse than the present."""
    return {name: sorted({*values, getattr(design, name)}) for name, values in ranges.items()}


def _pick(mission, ranges: dict, tried: list[tuple]) -> dict:
    """The design that meets most, then misses least, then costs least.

    ``tried`` holds a design, its table and its cost, where a lower cost is better.
    """

    def rank(item):
        _, table, cost = item
        open_lines = sum(line.state != "met" for line in table)
        return open_lines, round(sum(line.shortfall for line in table), 9), cost

    best, table, _ = min(tried, key=rank)
    x, y = list(ranges)[-2:]
    rest = [name for name in ranges if name not in (x, y)]
    # The two inputs with the most to say, for the best value of the other one.
    cells = [
        {
            "x": getattr(design, x),
            "y": getattr(design, y),
            "met": sum(line.state == "met" for line in lines),
        }
        for design, lines, _ in tried
        if all(getattr(design, name) == getattr(best, name) for name in rest)
    ]
    present = next(lines for design, lines, _ in tried if design == mission.design)
    return {
        "design": asdict(best),
        "changed": [
            name for name in ranges if getattr(best, name) != getattr(mission.design, name)
        ],
        "works": all(line.state == "met" for line in table),
        "met": sum(line.state == "met" for line in table),
        "met_before": sum(line.state == "met" for line in present),
        "asked": len(table),
        "tried": len(tried),
        "working": sum(all(line.state == "met" for line in lines) for _, lines, _ in tried),
        "ranges": ranges,
        "map": {"x": x, "y": y, "cells": cells, "best": [getattr(best, x), getattr(best, y)]},
        "requirements": [line.as_data() for line in table],
    }


@lru_cache(maxsize=16)
def best_watch(mission: WatchMission) -> dict:
    """Every height, mirror and antenna of the range. Among working designs the lightest wins."""
    mission.validate()
    ranges, tried, orbits = _values(WATCH_RANGE, mission.design), [], {}
    for height, mirror, antenna in product(*ranges.values()):
        design = replace(mission.design, altitude_km=height, mirror_m=mirror, antenna_m=antenna)
        one = replace(mission, design=design)
        passes = orbits.setdefault(height, {})
        seen, error = _attempt(lambda one=one, passes=passes: _watch_pictures(one, passes))
        found, mass_error = _attempt(
            lambda design=design, seen=seen: solve(_watch_budget(design, seen))
        )
        mass, total = None, float("inf")
        if found:
            mass = {"total_kg": None}
            if found["converged"]:
                total = round(found["total_kg"], 3)
                fixed, parts = found["fixed"], found["parts"]
                mass = {"total_kg": total} | _heaviest(
                    {key: fixed.get(f"{key}_kg", parts.get(key, 0.0)) for key in HEAVY_NAMES}
                    | {"other": BudgetDesign.other_mass_kg}
                )
        tried.append((design, _watch_table(one, seen, error, mass, mass_error), total))
    return _pick(mission, ranges, tried)


@lru_cache(maxsize=16)
def best_contact(mission: ContactMission) -> dict:
    """Every number of relays, antenna and speed of the range, on the present orbit.

    Among working designs the one with the fewest relays wins, then the smallest antenna.
    """
    mission.validate()
    ranges, tried = _values(CONTACT_RANGE, mission.design), []
    stations, end = list(mission.stations), CONTACT_DAYS * DAY_S
    everyone = range(len(stations))
    for count in ranges["relays"]:
        base = replace(mission, design=replace(mission.design, relays=count))

        def fly(base=base) -> dict:
            if not stations:
                raise ValidationError("Choose at least one station on the Earth.")
            scene = Scene(base.relay_design())
            # Only the radio differs between the designs that follow.
            return {"scene": scene} | contact_legs(scene, stations, radio=False)

        flight, error = _attempt(fly)
        reached: dict[float, dict] = {}
        for antenna, speed in product(ranges["antenna_m"], ranges["speed_kbit_s"]):
            design = replace(base.design, antenna_m=antenna, speed_kbit_s=speed)
            one, seen = replace(base, design=design), None
            if flight:
                scene, reach = flight["scene"], one.radio().reach_km
                # No relay is ever farther than this, so a longer reach changes nothing.
                key = min(reach, scene.highest_km + 2 * MOON_RADIUS_KM)
                if key not in reached:
                    legs = flight | {"team": in_reach(scene, flight["near"], key)}
                    full = serve_with(legs, range(count), everyone, end)
                    fewer = [
                        serve_with(legs, chosen, everyone, end)
                        for chosen in combinations(range(count), count - 1)
                    ]
                    reached[key] = {"full": full, "fewer": fewer}
                seen = _contact_numbers(one, **reached[key], highest_km=scene.highest_km)
            table = _contact_table(one, seen, error)
            tried.append((design, table, (count, antenna, -speed)))
    return _pick(mission, ranges, tried)
