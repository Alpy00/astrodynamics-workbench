"""A complete rendezvous, from a lower orbit far behind a station to the docking port.

Phases
------
1. Catch up: the ship waits on a lower circular orbit, which is faster, until the angle to
   the station is right.
2. Climb: a two-burn Hohmann transfer ends at rest at a hold point behind the station.
3. Hop: a half-orbit transfer to a point just outside the last few hundred metres.
4. Final approach: a straight line with a speed that falls with distance.

Everything up to the final approach uses exact two-body motion. The final approach follows a
prescribed straight line; its thrust comes from the Clohessy-Wiltshire equations, which are
accurate to better than a millimetre per second squared within a kilometre.

Axes: rotating with the station. x points away from the Earth, y along the direction of
flight, z out of the orbit plane. Units: km, km/s, s; metres and m/s where a name says so.
The station's orbit is circular. Drag, J2, plume limits and navigation errors are left out.
"""

from dataclasses import dataclass

import numpy as np

from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.rendezvous import cw_matrix, nonlinear_relative

STANDARD_GRAVITY = 9.80665  # m/s²
APPROACH_GAIN = 0.002  # 1/s: speed falls by 2 mm/s per metre of remaining distance
HOLD_S = 600.0
NEAR_HOLD_S = 300.0
HEIGHT_SCALE = 12.0  # the view from space draws the height difference this much larger
STATION_HALF_SIZE_M = 55.0  # half the 109 m span of the International Space Station


@dataclass(frozen=True)
class DockingDesign:
    """Station height and the ship's start, both circular; distances along the orbit."""

    station_altitude_km: float = 420.0
    behind_km: float = 600.0
    below_km: float = 20.0
    hold_km: float = 2.0
    near_m: float = 250.0
    side: str = "behind"
    contact_speed_m_s: float = 0.1
    mass_kg: float = 12000.0
    isp_s: float = 300.0

    def validate(self):
        values = [
            self.station_altitude_km,
            self.behind_km,
            self.below_km,
            self.hold_km,
            self.near_m,
            self.contact_speed_m_s,
            self.mass_kg,
            self.isp_s,
        ]
        if not np.all(np.isfinite(values)):
            raise ValidationError("Docking inputs must be finite numbers.")
        checks = (
            (200 <= self.station_altitude_km <= 2000, "Station height must be 200 to 2000 km."),
            (2 <= self.below_km <= 100, "Start 2 to 100 km below the station."),
            (
                self.station_altitude_km - self.below_km >= 150,
                "The starting orbit must stay above 150 km.",
            ),
            (10 <= self.behind_km <= 15_000, "Start 10 to 15000 km behind the station."),
            (0.5 <= self.hold_km <= 10, "The hold point must be 0.5 to 10 km behind."),
            (100 <= self.near_m <= 1000, "The last stop must be 100 to 1000 m away."),
            (self.near_m < self.hold_km * 1000, "The last stop must be closer than the hold."),
            (self.side in ("behind", "below"), "Approach from behind or from below."),
            (0.02 <= self.contact_speed_m_s <= 0.5, "Contact speed must be 0.02 to 0.5 m/s."),
            (100 <= self.mass_kg <= 500_000, "Ship mass must be 100 to 500000 kg."),
            (50 <= self.isp_s <= 500, "Engine efficiency must be 50 to 500 s."),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)
        return self


def hohmann_wait(design: DockingDesign):
    """Waiting time (s), transfer time (s) and the two burns (km/s) to reach the hold point."""
    r_station = EARTH_RADIUS + design.station_altitude_km
    r_ship = r_station - design.below_km
    n_station, n_ship = np.sqrt(EARTH_MU / np.array([r_station, r_ship]) ** 3)
    a = (r_station + r_ship) / 2
    transfer = np.pi * np.sqrt(a**3 / EARTH_MU)
    # Station's lead angle at departure so that the ship arrives `hold` behind it.
    lead = design.hold_km / r_station + np.pi - n_station * transfer
    gap = design.behind_km / r_station
    if gap <= lead:
        raise ValidationError(
            f"Start at least {np.ceil(lead * r_station):.0f} km behind: the climb itself needs "
            "that much room."
        )
    wait = (gap - lead) / (n_ship - n_station)
    speed = np.sqrt(EARTH_MU / np.array([r_ship, r_station]))
    perigee = np.sqrt(EARTH_MU * (2 / r_ship - 1 / a))
    apogee = np.sqrt(EARTH_MU * (2 / r_station - 1 / a))
    return float(wait), float(transfer), float(perigee - speed[0]), float(speed[1] - apogee)


def half_orbit_hop(n, radius, start, end):
    """In-plane departure and arrival velocities (km/s) for an exact half-orbit transfer.

    Clohessy-Wiltshire gives the first guess; Newton steps then meet ``end`` within 1 mm on
    the exact two-body path. In the plane this transfer time is regular, unlike out of it.
    """
    duration = np.pi / n
    phi = cw_matrix(n, duration)
    gain = phi[:2, 3:5]
    velocity = np.linalg.solve(gain, end[:2] - phi[:2, :3] @ start)
    for _ in range(25):
        reached = nonlinear_relative(np.r_[start, velocity, 0.0], radius, n, np.array([duration]))[
            0
        ]
        miss = end[:2] - reached[:2]
        if np.linalg.norm(miss) < 1e-6:
            return np.r_[velocity, 0.0], reached[3:], duration
        velocity = velocity + np.linalg.solve(gain, miss)
    raise PropagationError("The hop to the station could not be corrected.")


def final_approach(n, distance_m, contact_m_s, side, samples):
    """Straight-line approach: times (s), distance (m), speed (m/s) and control Δv (m/s)."""
    k = APPROACH_GAIN
    duration = np.log((distance_m * k + contact_m_s) / contact_m_s) / k
    t = np.linspace(0, duration, samples)
    distance = (distance_m + contact_m_s / k) * np.exp(-k * t) - contact_m_s / k
    speed = k * distance + contact_m_s
    # Along the line: deceleration k·speed. Across it: the Coriolis term 2n·speed. From below,
    # gravity-gradient 3n²·distance also pulls the ship down.
    along = -k * speed
    across = 2 * n * speed
    if side == "below":
        along = along + 3 * n**2 * distance
    thrust = np.hypot(along, across)
    control = float(np.trapezoid(thrust, t) + speed[0])  # plus the push that starts the approach
    return t, np.maximum(distance, 0), speed, control


def drift_clearance(state, radius, n):
    """Closest distance (km) to the station in one orbit after every engine stops."""
    times = np.linspace(0, 2 * np.pi / n, 721)
    path = nonlinear_relative(state, radius, n, times)[:, :3]
    return float(np.linalg.norm(path, axis=1).min()), path[::6]


def _on_orbit(height, along, radius):
    """Station-centred x, y (km) of a point given by height and distance along the orbit."""
    angle = along / radius
    r = radius + height
    return np.column_stack((r * np.cos(angle) - radius, r * np.sin(angle), np.zeros(len(r))))


def plan_docking(design: DockingDesign | None = None) -> dict:
    """Plan all four phases, their cost, and what happens if the engine stops in each one."""
    design = (design or DockingDesign()).validate()
    radius = EARTH_RADIUS + design.station_altitude_km
    n = float(np.sqrt(EARTH_MU / radius**3))
    period = 2 * np.pi / n
    r_ship = radius - design.below_km
    n_ship = float(np.sqrt(EARTH_MU / r_ship**3))
    wait, transfer, burn_1, burn_2 = hohmann_wait(design)

    # Phase 1: two circular orbits. `gap` is the arc from ship to station, in km.
    laps = wait * n / (2 * np.pi)
    count = int(np.clip(np.ceil(laps * 40), 150, 600))
    t1 = np.linspace(0, wait, count)
    gap = design.behind_km - (n_ship - n) * t1 * radius
    # Phase 2: half an ellipse from perigee to apogee, solved in eccentric anomaly.
    a = (radius + r_ship) / 2
    e = (radius - r_ship) / (radius + r_ship)
    mean = np.linspace(0, np.pi, 100)
    anomaly = mean.copy()
    for _ in range(20):
        anomaly = anomaly - (anomaly - e * np.sin(anomaly) - mean) / (1 - e * np.cos(anomaly))
    true = 2 * np.arctan2(
        np.sqrt(1 + e) * np.sin(anomaly / 2), np.sqrt(1 - e) * np.cos(anomaly / 2)
    )
    t2 = mean / np.pi * transfer
    height_2 = a * (1 - e * np.cos(anomaly)) - radius
    along_2 = -gap[-1] + (true - n * t2) * radius

    hold = _on_orbit(np.zeros(1), np.array([-design.hold_km]), radius)[0]
    near = design.near_m / 1000
    end = np.array([0.0, -near, 0.0]) if design.side == "behind" else np.array([-near, 0.0, 0.0])
    leave, arrive, hop_time = half_orbit_hop(n, radius, hold, end)
    t4 = np.linspace(0, hop_time, 130)
    hop = nonlinear_relative(np.r_[hold, leave], radius, n, t4)
    t6, distance, speed, control = final_approach(
        n, design.near_m, design.contact_speed_m_s, design.side, 150
    )
    direction = end / near
    final = distance[:, None] / 1000 * direction

    # One list of frames for the whole flight. The clock runs slower as the ship gets closer.
    starts = np.cumsum([0, wait, transfer, HOLD_S, hop_time, NEAR_HOLD_S])
    parts = [
        ("catch-up", t1, _on_orbit(np.full(count, -design.below_km), -gap, radius)),
        ("climb", t2, _on_orbit(height_2, along_2, radius)),
        ("hold", np.linspace(0, HOLD_S, 12), np.repeat(hold[None], 12, 0)),
        ("hop", t4, hop[:, :3]),
        ("near", np.linspace(0, NEAR_HOLD_S, 12), np.repeat(end[None], 12, 0)),
        ("final", t6, final),
    ]
    time = np.concatenate([start + t for start, (_, t, _) in zip(starts, parts, strict=True)])
    path = np.vstack([p for _, _, p in parts])
    phase = [name for name, t, _ in parts for _ in t]
    first = dict(zip([p[0] for p in parts], np.cumsum([0] + [len(p[1]) for p in parts[:-1]]),
                     strict=True))  # fmt: skip
    range_km = np.linalg.norm(path, axis=1)
    height = np.hypot(radius + path[:, 0], path[:, 1]) - radius
    along = np.arctan2(path[:, 1], radius + path[:, 0]) * radius
    along[: len(t1)] = -gap  # arcs longer than half a turn must not wrap
    closing = np.concatenate(
        [
            np.full(len(t1), (n_ship - n) * radius * 1000),
            np.abs(np.gradient(along_2, t2)) * 1000,
            np.zeros(12),
            np.linalg.norm(hop[:, 3:], axis=1) * 1000,
            np.zeros(12),
            speed,
        ]
    )
    # Inertial angles for the view from space, with the height difference enlarged.
    station_angle = n * time
    drawn = radius + height * HEIGHT_SCALE
    ship_angle = station_angle + along / radius
    circle = np.linspace(0, 2 * np.pi, 181)
    turning = np.column_stack((drawn * np.cos(along / radius), drawn * np.sin(along / radius)))

    def ring(size):
        return np.column_stack((size * np.cos(circle), size * np.sin(circle), np.zeros(181)))

    # What if every engine stops? Tested at the start of each phase and along the last line.
    checks = []

    def check(label, state, frame):
        closest, drift = drift_clearance(state, radius, n)
        checks.append(
            {
                "at": label,
                "frame": int(frame),
                "closest_m": round(closest * 1000, 1),
                "clear": bool(closest * 1000 > STATION_HALF_SIZE_M),
                "path_km": np.round(drift, 5).tolist(),
            }
        )

    check("Waiting at the hold point", np.r_[hold, 0, 0, 0], first["hold"])
    check("The braking burn after the hop fails", hop[-1], first["near"])
    for part in (0.35, 0.7):
        i = int(part * (len(t6) - 1))
        check(
            f"{distance[i]:.0f} m from the port",
            np.r_[final[i], -direction * speed[i] / 1000],
            first["final"] + i,
        )
    # The beginner's idea: point at the station and push.
    push = 1.0
    straight = nonlinear_relative(
        np.r_[hold, 0, push / 1000, 0], radius, n, np.linspace(0, period, 181)
    )[:, :3]

    # A point behind the station stays put by itself. Below it the ship is too slow for its
    # height, so the thrusters must carry 3n²·distance for as long as it waits.
    hold_up = 3 * n**2 * design.near_m * NEAR_HOLD_S
    waiting = [("Hold still below the station", hold_up, first["near"])]
    if design.side == "behind":
        waiting = []
    burns = [
        ("Start the climb", burn_1 * 1000, first["climb"]),
        ("Stop at the hold point", burn_2 * 1000, first["hold"]),
        ("Start the hop", float(np.linalg.norm(leave) * 1000), first["hop"]),
        ("Stop next to the station", float(np.linalg.norm(arrive) * 1000), first["near"]),
        *waiting,
        ("Steer along the last line", control, first["final"]),
    ]
    total = sum(size for _, size, _ in burns)
    propellant = design.mass_kg * (1 - np.exp(-total / (design.isp_s * STANDARD_GRAVITY)))
    lap = 2 * np.pi / n
    return {
        "time_s": np.round(time, 2).tolist(),
        "phase": phase,
        "phase_start": {name: int(value) for name, value in first.items()},
        "relative_km": np.round(path, 6).tolist(),
        "height_km": np.round(height, 5).tolist(),
        "along_km": np.round(along, 5).tolist(),
        "range_km": np.round(range_km, 6).tolist(),
        "closing_m_s": np.round(closing, 4).tolist(),
        "station_radius_km": radius,
        "space": {
            "height_scale": HEIGHT_SCALE,
            "ship_km": np.round(
                np.column_stack(
                    (drawn * np.cos(ship_angle), drawn * np.sin(ship_angle), 0 * drawn)
                ),
                1,
            ).tolist(),
            "station_km": np.round(
                np.column_stack(
                    (radius * np.cos(station_angle), radius * np.sin(station_angle), 0 * drawn)
                ),
                1,
            ).tolist(),
            "ship_turning_km": np.round(turning, 3).tolist(),
            "station_angle_deg": np.round(np.degrees(station_angle), 3).tolist(),
            "station_orbit_km": np.round(ring(radius), 1).tolist(),
            "ship_orbit_km": np.round(ring(radius - design.below_km * HEIGHT_SCALE), 1).tolist(),
        },
        "burns": [
            {"name": name, "delta_v_m_s": round(size, 3), "frame": int(frame)}
            for name, size, frame in burns
        ],
        "total_delta_v_m_s": round(total, 2),
        "propellant_kg": round(float(propellant), 1),
        "duration_h": round(float(time[-1]) / 3600, 3),
        "catch_up_km_per_lap": round(float((n_ship - n) * radius * lap), 1),
        "catch_up_laps": round(laps, 2),
        "hop_min": round(hop_time / 60, 1),
        "final_min": round(float(t6[-1]) / 60, 1),
        "contact_speed_m_s": design.contact_speed_m_s,
        "period_min": round(period / 60, 2),
        "failures": checks,
        "straight_push": {
            "speed_m_s": push,
            "path_km": np.round(straight, 5).tolist(),
            "closest_m": round(float(np.linalg.norm(straight, axis=1).min()) * 1000, 0),
            "after_one_lap_km": round(float(straight[-1, 1]), 2),
        },
        "frame": "Station-centred rotating axes: x away from the Earth, y along the flight "
        "direction, z out of the orbit plane; km. The view from space is inertial.",
        "notices": [
            "Both spacecraft follow exact two-body motion until the last few hundred metres. "
            "The station's orbit is a circle; air drag and the Earth's bulge are left out.",
            "The final approach is a prescribed straight line. Its engine cost comes from the "
            "Clohessy-Wiltshire equations and assumes perfect steering.",
            f"“Clear” means the drifting ship stays more than {STATION_HALF_SIZE_M:.0f} m from "
            "the docking port for one orbit. That is half the span of the International "
            "Space Station.",
            "Real missions add corrections, checks and waiting time, so they use more "
            "propellant and usually take longer.",
        ],
    }
