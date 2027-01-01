"""Apollo 11 rebuilt from the numbers NASA published, flown through our own gravity model.

Source of every published value: R. W. Orloff, *Apollo by the Numbers*, NASA SP-4029. Times are
ground elapsed time (GET) from launch at 1969-07-16 13:32:00 GMT. Published units (ft/s, nautical
miles) are converted here, by the named constants below, and nowhere else.

How the flight is rebuilt
-------------------------
* Outbound: the published state at trans-lunar injection is integrated with Earth, Moon and Sun
  gravity and the Earth's equatorial bulge. The published numbers are rounded and small vents were
  not tabulated, so a small speed change at injection and the direction of the midcourse burn (its
  size is the published one) are adjusted by least squares until the Moon arrival matches,
  before the lowest point, where the real burn began.
* Lunar orbit: circular, in the arrival plane, at the radius near 60 nautical miles that puts the
  spacecraft at the right place for the trip home. This part is a drawing aid, not a prediction.
* Return: the burn that leads to the published entry interface time and a 40 km perigee is solved.
  Its size is then compared with the published one, which the solution never uses.
"""

from functools import lru_cache

import erfa
import numpy as np
from astropy.time import Time, TimeDelta
from scipy.optimize import least_squares

from astrodynamics.coasting import coast
from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS, MOON_MU
from astrodynamics.exceptions import PropagationError
from astrodynamics.lunar_transfer import (
    _Ephemeris,
    inclination_deg,
    moon_pole,
    periapsis,
)
from astrodynamics.sun_earth_moon import MOON_RADIUS_KM

FOOT_KM = 0.0003048
NAUTICAL_MILE_KM = 1.852
LAUNCH = Time("1969-07-16T13:32:00", scale="utc")


def get_seconds(hours, minutes, seconds=0.0):
    """Ground elapsed time as seconds after launch."""
    return hours * 3600 + minutes * 60 + seconds


TLI = get_seconds(2, 50, 13.03)
SEPARATION = get_seconds(3, 15, 23.0)
DOCKING = get_seconds(3, 24, 3.7)
EVASIVE = get_seconds(4, 40, 3.0)
MIDCOURSE = get_seconds(26, 45, 0.0)
ORBIT_INSERTION = get_seconds(75, 49, 50.37)
SECOND_INSERTION = get_seconds(80, 11, 36.75)
LANDING = get_seconds(102, 45, 39.9)
LIFTOFF = get_seconds(124, 22, 0.79)
LUNAR_DOCKING = get_seconds(128, 3, 0.0)
RETURN_BURN = get_seconds(135, 24, 58.0)
LAST_CORRECTION = get_seconds(150, 29, 57.4)
ENTRY = get_seconds(195, 3, 5.7)
SPLASHDOWN = get_seconds(195, 18, 35.0)
END_S = ENTRY - TLI

# Geodetic latitude and longitude (deg), altitude (nautical miles), speed (ft/s), flight-path angle
# and heading (deg, east of north), all relative to space-fixed axes at injection.
_TLI_STATE = (9.983, -164.8373, 180.581, 35545.6, 7.367, 60.073)
_EVASIVE_FROM, _EVASIVE_TO = (14680.0, 64.30, 113.73), (14663.0, 64.25, 113.74)
PUBLISHED = {
    "separation": (3815.190, 24962.5),
    "docking": (5317.6, 22662.5),
    "evasive": (16620.8, 14680.0),
    "midcourse": (109475.3, 5025.0),
    "arrival": (86.7, 8250.0),
    "evasive_ft_s": 19.7,
    "midcourse_ft_s": 20.9,
    "return_ft_s": 3279.0,
    "last_correction": (169087.2, 4075.0),
    "entry_ft_s": 36194.4,
}
PERILUNE_KM = MOON_RADIUS_KM + 60.0 * NAUTICAL_MILE_KM
ENTRY_ALTITUDE_KM = 400_000 * FOOT_KM
RETURN_PERIGEE_KM = EARTH_RADIUS + 40.0
ARRIVAL_INCLINATION_DEG = 178.75


@lru_cache(maxsize=1)
def ephemeris():
    return _Ephemeris(epoch(), END_S / 86400 + 1)


def epoch():
    """Injection epoch; every ``t`` below is seconds after it."""
    return LAUNCH + TimeDelta(TLI, format="sec")


def fly(state, start, end):
    """Geocentric ICRS state at ``end`` after an engine-off stretch from ``start``."""
    return coast(ephemeris(), np.asarray(state), start, end)(end)


def _earth_axes(t):
    """GCRS to Earth-fixed rotation (UT1 taken as UTC, no polar motion)."""
    time = epoch() + TimeDelta(t, format="sec")
    tt, utc = time.tt, time.utc
    return erfa.c2t06a(tt.jd1, tt.jd2, utc.jd1, utc.jd2, 0.0, 0.0)


def _local(t, position):
    """Rows up, east, north at a geocentric ICRS position."""
    rotation = _earth_axes(t)
    up = rotation @ position / np.linalg.norm(position)
    east = np.cross([0, 0, 1.0], up)
    east /= np.linalg.norm(east)
    return np.array([up, east, np.cross(up, east)]) @ rotation


def _velocity(speed_ft_s, path_deg, heading_deg):
    """Up, east, north components in km/s of a published speed, path angle and heading."""
    path, heading = np.radians([path_deg, heading_deg])
    level = np.cos(path)
    return (speed_ft_s * FOOT_KM) * np.array(
        [np.sin(path), level * np.sin(heading), level * np.cos(heading)]
    )


def altitude_and_speed(t, state):
    """Altitude above the WGS84 ellipsoid in nautical miles and inertial speed in ft/s."""
    height = erfa.gc2gd(1, _earth_axes(t) @ state[:3] * 1000)[2] / 1000
    return float(height / NAUTICAL_MILE_KM), float(np.linalg.norm(state[3:]) / FOOT_KM)


def injection_state():
    """The published trans-lunar injection state as geocentric ICRS km and km/s."""
    latitude, longitude, altitude, *motion = _TLI_STATE
    fixed = erfa.gd2gc(
        1, np.radians(longitude), np.radians(latitude), altitude * NAUTICAL_MILE_KM * 1000
    )
    position = _earth_axes(0.0).T @ fixed / 1000
    return np.r_[position, _velocity(*motion) @ _local(0.0, position)]


def _evade(state):
    """Add the published evasive burn: published size, direction from the published angles."""
    change = _velocity(*_EVASIVE_TO) - _velocity(*_EVASIVE_FROM)
    change *= PUBLISHED["evasive_ft_s"] * FOOT_KM / np.linalg.norm(change)
    return state + np.r_[np.zeros(3), change @ _local(EVASIVE - TLI, state[:3])]


def outbound(adjustment):
    """States (injection, before and after the midcourse burn, arrival) for six corrections.

    ``adjustment`` holds the injection speed change along up, east, north and the midcourse burn
    in ICRS axes, all in m/s.
    """
    start = injection_state()
    start[3:] += (np.asarray(adjustment[:3]) / 1000) @ _local(0.0, start[:3])
    coast = fly(start, 0.0, EVASIVE - TLI)
    before = fly(_evade(coast), EVASIVE - TLI, MIDCOURSE - TLI)
    after = before + np.r_[np.zeros(3), np.asarray(adjustment[3:]) / 1000]
    arrival = fly(after, MIDCOURSE - TLI, ORBIT_INSERTION - TLI)
    return start, before, after, arrival


def moon_relative(t, state):
    position, velocity = ephemeris().moon_state(t)
    return state[:3] - position, state[3:] - velocity


def _path_angle_deg(position, velocity):
    """Angle of the motion above the local horizon, deg. Negative on the way down."""
    climb = position @ velocity / np.linalg.norm(position) / np.linalg.norm(velocity)
    return float(np.degrees(np.arcsin(climb)))


def _solve_outbound():
    pole = moon_pole(LAUNCH + TimeDelta(ORBIT_INSERTION, format="sec"))
    nautical = NAUTICAL_MILE_KM

    def residuals(x):
        _, before, _, arrival = outbound(x)
        r, v = moon_relative(ORBIT_INSERTION - TLI, arrival)
        perilune = periapsis(r[None], v[None], MOON_MU)[0][0]
        altitude, speed = altitude_and_speed(MIDCOURSE - TLI, before)
        size = np.linalg.norm(x[3:]) - PUBLISHED["midcourse_ft_s"] * FOOT_KM * 1000
        return np.r_[
            (np.linalg.norm(r) - MOON_RADIUS_KM - PUBLISHED["arrival"][0] * nautical) / 2,
            (perilune - PERILUNE_KM) / 2,
            size / 0.05,
            (altitude - PUBLISHED["midcourse"][0]) / 20,
            (speed - PUBLISHED["midcourse"][1]) / 2,
            max(0.0, _path_angle_deg(r, v)),  # the burn began on the way down to the low point
            x[:3] / 3,
            inclination_deg(r[None], v[None], pole)[0] - ARRIVAL_INCLINATION_DEG,
        ]

    # Two paths pass the Moon at the published height, one on its way down and one on its way up.
    # This start lies near the first one.
    return least_squares(
        residuals, [-2, 0, 0, 3, -3, 0], diff_step=1e-3, x_scale=[1, 1, 1, 3, 3, 3], max_nfev=60
    ).x


def lunar_axes(normal):
    """Two unit vectors spanning the lunar orbit plane; the angle runs in the flight direction."""
    first = np.cross(normal, [1.0, 0, 0])
    first /= np.linalg.norm(first)
    return first, np.cross(normal, first)


def lunar_state(t, normal, angle, radius, extra=0.0):
    """Geocentric state on the circular lunar orbit with ``extra`` km/s along the track."""
    first, second = lunar_axes(normal)
    outward = np.cos(angle) * first + np.sin(angle) * second
    along = np.cross(normal, outward)
    moon, velocity = ephemeris().moon_state(t)
    speed = np.sqrt(MOON_MU / radius) + extra
    return np.r_[moon + radius * outward, velocity + speed * along]


def _solve_return(normal, radius):
    """Angle on the lunar orbit and burn (km/s) that reach the entry interface on time."""
    start, end = RETURN_BURN - TLI, ENTRY - TLI
    early = 6 * 3600.0

    def approach(x):
        state = fly(lunar_state(start, normal, x[0], radius, x[1]), start, end - early)
        perigee, wait = periapsis(state[None, :3], state[None, 3:], EARTH_MU)
        return perigee[0], wait[0] - early

    def coarse(angle):
        perigee, wait = approach([angle, 0.98])
        return abs(wait) / 3600 + abs(perigee - RETURN_PERIGEE_KM) / 20_000

    guess = min(np.arange(0, 2 * np.pi, np.pi / 18), key=coarse)

    x, lead = np.array([guess, 0.98]), 120.0
    for _ in range(6):

        def conditions(x, lead=lead):
            perigee, wait = approach(x)
            return [(perigee - RETURN_PERIGEE_KM) / 50, (wait - lead) / 60]

        x = least_squares(conditions, x, diff_step=1e-6, x_scale=[0.05, 0.02]).x
        state = fly(lunar_state(start, normal, x[0], radius, x[1]), start, end)
        excess = altitude_and_speed(end, state)[0] * NAUTICAL_MILE_KM - ENTRY_ALTITUDE_KM
        if abs(excess) < 0.05:
            return x
        # Too high means too early: the perigee has to come sooner after the entry time.
        lead += excess / (state[:3] @ state[3:] / np.linalg.norm(state[:3]))
    raise PropagationError("The Apollo 11 return did not reach the entry interface.")


def solve_flight():
    """Solve the whole flight. Takes a few seconds; ``scripts/solve_apollo_11.py`` stores it."""
    adjustment = _solve_outbound()
    arrival = outbound(adjustment)[-1]
    r, v = moon_relative(ORBIT_INSERTION - TLI, arrival)
    normal = np.cross(r, v)
    normal /= np.linalg.norm(normal)
    coast = float(periapsis(r[None], v[None], MOON_MU)[1][0])
    perilune = ORBIT_INSERTION - TLI + coast
    closest = fly(arrival, ORBIT_INSERTION - TLI, perilune)
    outward = moon_relative(perilune, closest)[0]
    first, second = lunar_axes(normal)
    start_angle = float(np.arctan2(outward @ second, outward @ first))
    stay = RETURN_BURN - TLI - perilune
    radius = PERILUNE_KM
    for _ in range(4):
        angle, burn = _solve_return(normal, radius)
        turns = np.sqrt(MOON_MU / radius**3) * stay / (2 * np.pi)
        part = ((angle - start_angle) / (2 * np.pi)) % 1.0
        whole = round(turns - part) + part
        fitted = (MOON_MU * (stay / (2 * np.pi * whole)) ** 2) ** (1 / 3)
        change, radius = abs(fitted - radius), float(fitted)
        if change < 0.01:
            break
    return {
        "adjustment_m_s": [float(v) for v in adjustment],
        "normal": normal.tolist(),
        "perilune_s": float(perilune),
        "start_angle_rad": start_angle,
        "orbit_radius_km": float(radius),
        "return_angle_rad": float(angle),
        "return_burn_km_s": float(burn),
    }


def lunar_angle(solution, t):
    """Angle on the circular lunar orbit at ``t`` seconds after injection."""
    rate = np.sqrt(MOON_MU / solution["orbit_radius_km"] ** 3)
    return solution["start_angle_rad"] + rate * (t - solution["perilune_s"])
