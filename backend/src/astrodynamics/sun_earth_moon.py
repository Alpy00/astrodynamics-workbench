"""Positions, orientations and lighting of the Sun, Earth and Moon at any instant.

Output axes: mean ecliptic and equinox of J2000 (ICRS rotated about x by the IAU 2006 J2000
mean obliquity, 84381.406 arcseconds; the ~20 mas frame bias is ignored). Two origins are
reported: Earth's centre (geocentric) and the Sun's centre (heliocentric). Positions are km.

Ephemeris: Astropy's built-in solar-system ephemeris (ERFA epv00 for Earth and the Sun, ERFA
moon98 for the Moon), evaluated at the TDB instant of each UTC input. Positions are geometric:
light time and aberration are not applied.

Orientation: Earth uses IAU 2006/2000A celestial-to-intermediate rotation and the Earth
rotation angle, with UT1 approximated by UTC and polar motion set to zero (as in the ground-track
laboratory). The Moon uses the IAU WGCCRE mean-Earth/polar-axis model (Archinal et al. 2011),
which includes the physical librations through its periodic terms.
"""

from dataclasses import dataclass

import erfa
import numpy as np
from astropy.coordinates import get_body_barycentric
from astropy.time import Time, TimeDelta

from astrodynamics.constants import AU_KM, DAY_S
from astrodynamics.earth_labs import parse_epoch
from astrodynamics.exceptions import EphemerisError, ValidationError

EARTH_EQUATORIAL_RADIUS_KM = 6378.137
MOON_RADIUS_KM = 1737.4
SUN_RADIUS_KM = 695_700.0
J2000_OBLIQUITY_RAD = np.deg2rad(84381.406 / 3600)
MAX_SAMPLES = 401
MAX_SPAN_DAYS = 200.0
PHASE_NAMES = ("New moon", "First quarter", "Full moon", "Last quarter")
BETWEEN_NAMES = ("Waxing crescent", "Waxing gibbous", "Waning gibbous", "Waning crescent")
# A principal phase name is shown within this elongation of the exact instant (about 12 h).
PRINCIPAL_PHASE_WINDOW_DEG = 6.0
MOON_TRACK_MARGIN_DAYS = 15.0
MOON_TRACK_STEP_DAYS = 0.25
EARTH_TRACK_MARGIN_DAYS = 184.0
EARTH_TRACK_STEP_DAYS = 2.0
PHASE_MARGIN_DAYS = 32.0


def days(values) -> TimeDelta:
    """A TimeDelta of `values` days (86,400 s each)."""
    return TimeDelta(np.asarray(values, dtype=float) * DAY_S, format="sec")


def frame_x(angle):
    """IAU frame rotation R1(angle): rotates the axes, not the vector."""
    c, s = np.cos(angle), np.sin(angle)
    return np.array([[1, 0, 0], [0, c, s], [0, -s, c]])


def frame_z(angle):
    """IAU frame rotation R3(angle)."""
    c, s = np.cos(angle), np.sin(angle)
    return np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]])


# ICRS components to mean ecliptic of J2000 components.
ICRS_TO_ECLIPTIC = frame_x(J2000_OBLIQUITY_RAD)


def icrs_to_ecliptic(vectors):
    """Rotate (n, 3) ICRS-axis vectors to J2000 mean-ecliptic axes. Length is unchanged."""
    return np.asarray(vectors) @ ICRS_TO_ECLIPTIC.T


@dataclass(frozen=True)
class SkyRequest:
    """A UTC interval sampled at `samples` evenly spaced instants (both ends included).

    Times are ISO 8601 strings with a timezone, between 1972 and 2099.
    """

    start_utc: str
    end_utc: str
    samples: int = 97

    def times(self) -> Time:
        start, end = parse_epoch(self.start_utc), parse_epoch(self.end_utc)
        span_days = (end - start).to_value("day")
        if not 2 <= self.samples <= MAX_SAMPLES:
            raise ValidationError(f"Use 2 to {MAX_SAMPLES} samples.")
        if not 0 < span_days <= MAX_SPAN_DAYS:
            raise ValidationError(
                f"The end must follow the start by at most {MAX_SPAN_DAYS:g} days."
            )
        return start + days(np.linspace(0, span_days, self.samples))


def barycentric_km(body: str, times: Time) -> np.ndarray:
    """(n, 3) barycentric ICRS position in km from the built-in ephemeris."""
    try:
        position = get_body_barycentric(body, times, ephemeris="builtin")
    except Exception as exc:  # Astropy raises several types for unsupported epochs.
        raise EphemerisError(f"Ephemeris unavailable for {body}: {exc}") from exc
    return np.atleast_2d(position.xyz.to_value("km").T)


def earth_orientation(times: Time):
    """Earth body-fixed (ITRS) to ecliptic: pole matrices A and rotation angles θ.

    ITRS → ecliptic = A · Rz(θ), with A = ICRS_TO_ECLIPTIC · C2Iᵀ and θ the Earth rotation angle
    (unwrapped). Rz(θ) is the active rotation by θ about z, which equals the IAU R3(-θ).
    """
    tt = times.tt
    c2i = erfa.c2i06a(tt.jd1, tt.jd2)
    angle = np.unwrap(erfa.era00(times.utc.jd1, times.utc.jd2))
    pole = ICRS_TO_ECLIPTIC @ np.transpose(np.atleast_3d(c2i).reshape(-1, 3, 3), (0, 2, 1))
    return pole, angle


def _moon_terms(d):
    """IAU lunar fundamental arguments E1-E13 (rad) at `d` TDB days from J2000.0."""
    angles = {
        1: 125.045 - 0.0529921 * d,
        2: 250.089 - 0.1059842 * d,
        3: 260.008 + 13.0120009 * d,
        4: 176.625 + 13.3407154 * d,
        5: 357.529 + 0.9856003 * d,
        6: 311.589 + 26.4057084 * d,
        7: 134.963 + 13.0649930 * d,
        8: 276.617 + 0.3287146 * d,
        9: 34.226 + 1.7484877 * d,
        10: 15.134 - 0.1589763 * d,
        11: 119.743 + 0.0036096 * d,
        12: 239.961 + 0.1643573 * d,
        13: 25.053 + 12.9590088 * d,
    }
    return {key: np.deg2rad(value) for key, value in angles.items()}


def moon_pole_and_meridian(times: Time):
    """IAU WGCCRE Moon pole right ascension α₀, declination δ₀ and prime meridian W, in degrees.

    `d` is TDB days from J2000.0 and `T` Julian centuries (Archinal et al. 2011, table 2).
    """
    tdb = times.tdb
    elapsed = (tdb.jd1 - 2451545.0) + tdb.jd2
    centuries = elapsed / 36525.0
    e = _moon_terms(elapsed)
    sin = {key: np.sin(value) for key, value in e.items()}
    cos = {key: np.cos(value) for key, value in e.items()}
    alpha = (
        269.9949
        + 0.0031 * centuries
        - 3.8787 * sin[1]
        - 0.1204 * sin[2]
        + 0.0700 * sin[3]
        - 0.0172 * sin[4]
        + 0.0072 * sin[6]
        - 0.0052 * sin[10]
        + 0.0043 * sin[13]
    )
    delta = (
        66.5392
        + 0.0130 * centuries
        + 1.5419 * cos[1]
        + 0.0239 * cos[2]
        - 0.0278 * cos[3]
        + 0.0068 * cos[4]
        - 0.0029 * cos[6]
        + 0.0009 * cos[7]
        + 0.0008 * cos[10]
        - 0.0009 * cos[13]
    )
    meridian = (
        38.3213
        + 13.17635815 * elapsed
        - 1.4e-12 * elapsed**2
        + 3.5610 * sin[1]
        + 0.1208 * sin[2]
        - 0.0642 * sin[3]
        + 0.0158 * sin[4]
        + 0.0252 * sin[5]
        - 0.0066 * sin[6]
        - 0.0047 * sin[7]
        - 0.0046 * sin[8]
        + 0.0028 * sin[9]
        + 0.0052 * sin[10]
        + 0.0040 * sin[11]
        + 0.0019 * sin[12]
        - 0.0044 * sin[13]
    )
    return np.atleast_1d(alpha), np.atleast_1d(delta), np.atleast_1d(meridian)


def moon_orientation(times: Time):
    """Moon mean-Earth body frame to ecliptic: pole matrices A and rotation angles W (rad).

    Body → ICRF = R3(-(90° + α₀)) R1(-(90° - δ₀)) R3(-W), so A = ICRS_TO_ECLIPTIC ·
    R3(-(90° + α₀)) R1(-(90° - δ₀)) and the spin part is Rz(W) = R3(-W).
    """
    alpha, delta, meridian = moon_pole_and_meridian(times)
    pole = np.array(
        [
            ICRS_TO_ECLIPTIC @ frame_z(-np.deg2rad(90 + a)) @ frame_x(-np.deg2rad(90 - d))
            for a, d in zip(alpha, delta, strict=True)
        ]
    )
    return pole, np.unwrap(np.deg2rad(meridian))


def body_to_frame(pole, angle):
    """Full body-fixed → output-axes matrices A · Rz(θ), shape (n, 3, 3)."""
    c, s = np.cos(angle), np.sin(angle)
    spin = np.zeros((len(angle), 3, 3))
    spin[:, 0, 0], spin[:, 0, 1], spin[:, 1, 0], spin[:, 1, 1] = c, -s, s, c
    spin[:, 2, 2] = 1
    return pole @ spin


def _unit(vectors):
    return vectors / np.linalg.norm(vectors, axis=-1, keepdims=True)


def _lat_lon(vectors):
    """Latitude and longitude (degrees, east-positive, -180 to 180) of body-fixed directions."""
    unit = _unit(vectors)
    return np.rad2deg(np.arcsin(np.clip(unit[:, 2], -1, 1))), np.rad2deg(
        np.arctan2(unit[:, 1], unit[:, 0])
    )


def in_body_frame(matrices, vectors):
    """Express output-axis vectors in the body frame: Mᵀ v for each sample."""
    return np.einsum("nji,nj->ni", matrices, vectors)


def geocentric_state(times: Time):
    """Geocentric ecliptic Moon and Sun positions (km), shape (n, 3) each."""
    earth = barycentric_km("earth", times)
    moon = icrs_to_ecliptic(barycentric_km("moon", times) - earth)
    sun = icrs_to_ecliptic(barycentric_km("sun", times) - earth)
    return moon, sun


def elongation_deg(moon, sun):
    """Moon's ecliptic longitude minus the Sun's, 0 to 360°. 0 is new moon, 180 full moon."""
    difference = np.arctan2(moon[:, 1], moon[:, 0]) - np.arctan2(sun[:, 1], sun[:, 0])
    return np.rad2deg(difference) % 360


def _phase_offset(times: Time, target_deg):
    """Elongation minus the target angle, wrapped to -180..180 degrees."""
    moon, sun = geocentric_state(times)
    return (elongation_deg(moon, sun) - target_deg + 180) % 360 - 180


def principal_phases(start: Time, end: Time):
    """Every new moon, first quarter, full moon and last quarter between `start` and `end`.

    A principal phase is the instant the Moon's ecliptic longitude exceeds the Sun's by 0, 90,
    180 or 270 degrees (geometric J2000 ecliptic longitudes). The elongation always increases,
    by 10-16 degrees a day, so a half-day scan brackets each event; three vectorized Newton
    steps then refine every event to well under a second.
    """
    span = (end - start).to_value("day")
    grid = np.arange(0.0, span + 0.5, 0.5)
    moon, sun = geocentric_state(start + days(grid))
    elongation = np.rad2deg(np.unwrap(np.deg2rad(elongation_deg(moon, sun))))
    quarter = np.floor(elongation / 90)
    crossing = np.nonzero(np.diff(quarter) > 0)[0]
    if not len(crossing):
        return []
    target = quarter[crossing + 1] * 90
    when = grid[crossing] + 0.5 * (target - elongation[crossing]) / (
        elongation[crossing + 1] - elongation[crossing]
    )
    step = 1e-3
    for _ in range(3):
        value = _phase_offset(start + days(when), target)
        slope = (_phase_offset(start + days(when + step), target) - value) / step
        when = when - value / slope
    if np.max(np.abs(_phase_offset(start + days(when), target))) > 1e-4:
        raise EphemerisError("Lunar phase refinement did not converge.")
    names = [PHASE_NAMES[round(angle / 90) % 4] for angle in target]
    instants = start + days(when)
    return [
        {"name": name, "time_utc": _iso(instant)}
        for name, instant, offset in zip(names, instants, when, strict=True)
        if 0 <= offset <= span
    ]


def phase_name(elongation):
    """Name of the lunar phase for an elongation in degrees (0 new moon, 180 full moon)."""
    nearest = int(np.round(elongation / 90)) % 4
    if abs((elongation - 90 * nearest + 180) % 360 - 180) <= PRINCIPAL_PHASE_WINDOW_DEG:
        return PHASE_NAMES[nearest]
    return BETWEEN_NAMES[int(elongation // 90) % 4]


def _iso(time: Time) -> str:
    return time.utc.isot[:19] + "Z"


def _round(values, digits):
    return np.round(np.asarray(values, dtype=float), digits).tolist()


def _track(start: Time, first_day, last_day, step_day):
    offsets = np.arange(first_day, last_day + step_day / 2, step_day)
    return offsets, start + days(offsets)


def analyze_sun_earth_moon(request: SkyRequest):
    """Sampled geometry, orientation and lighting for the Sun, Earth and Moon.

    Returns positions in km (geocentric and heliocentric, J2000 ecliptic axes), body-fixed to
    ecliptic rotations for Earth and the Moon, lighting angles, sub-solar and sub-lunar points,
    principal lunar phases and two context tracks (the Moon around Earth, Earth around the Sun).
    """
    times = request.times()
    start, end = times[0], times[-1]
    span_days = (end - start).to_value("day")
    earth_bary = barycentric_km("earth", times)
    moon_bary = barycentric_km("moon", times)
    sun_bary = barycentric_km("sun", times)
    moon = icrs_to_ecliptic(moon_bary - earth_bary)
    sun = icrs_to_ecliptic(sun_bary - earth_bary)
    earth_helio = icrs_to_ecliptic(earth_bary - sun_bary)
    moon_helio = icrs_to_ecliptic(moon_bary - sun_bary)

    earth_pole, earth_angle = earth_orientation(times)
    moon_pole, moon_angle = moon_orientation(times)
    earth_fixed = body_to_frame(earth_pole, earth_angle)
    moon_fixed = body_to_frame(moon_pole, moon_angle)

    moon_to_sun = sun - moon
    phase_angle = np.arccos(np.clip(np.sum(_unit(-moon) * _unit(moon_to_sun), axis=1), -1, 1))
    elongation = elongation_deg(moon, sun)
    subsolar_lat, subsolar_lon = _lat_lon(in_body_frame(earth_fixed, sun))
    sublunar_lat, sublunar_lon = _lat_lon(in_body_frame(earth_fixed, moon))
    libration_lat, libration_lon = _lat_lon(in_body_frame(moon_fixed, -moon))
    moon_sun_lat, moon_sun_lon = _lat_lon(in_body_frame(moon_fixed, moon_to_sun))

    moon_offsets, moon_times = _track(
        start, -MOON_TRACK_MARGIN_DAYS, span_days + MOON_TRACK_MARGIN_DAYS, MOON_TRACK_STEP_DAYS
    )
    earth_offsets, earth_times = _track(
        start, -EARTH_TRACK_MARGIN_DAYS, span_days + EARTH_TRACK_MARGIN_DAYS, EARTH_TRACK_STEP_DAYS
    )
    moon_track, _ = geocentric_state(moon_times)
    earth_track = icrs_to_ecliptic(
        barycentric_km("earth", earth_times) - barycentric_km("sun", earth_times)
    )
    phases = principal_phases(start - days(PHASE_MARGIN_DAYS), end + days(PHASE_MARGIN_DAYS))
    point = lambda lat, lon: {"lat_deg": _round(lat, 4), "lon_deg": _round(lon, 4)}  # noqa: E731
    return {
        "start_utc": start.utc.isot + "Z",
        "times_utc": [_iso(time) for time in times],
        "elapsed_s": _round((times - start).to_value("s"), 3),
        "geocentric_km": {"moon": _round(moon, 1), "sun": _round(sun, 0)},
        "heliocentric_km": {"earth": _round(earth_helio, 0), "moon": _round(moon_helio, 0)},
        "earth_orientation": {
            "pole_matrix": _round(earth_pole.reshape(-1, 9), 7),
            "rotation_angle_rad": _round(earth_angle, 9),
        },
        "moon_orientation": {
            "pole_matrix": _round(moon_pole.reshape(-1, 9), 7),
            "rotation_angle_rad": _round(moon_angle, 9),
        },
        "earth_sun_km": _round(np.linalg.norm(sun, axis=1), 0),
        "earth_moon_km": _round(np.linalg.norm(moon, axis=1), 1),
        "illuminated_fraction": _round((1 + np.cos(phase_angle)) / 2, 5),
        "phase_angle_deg": _round(np.rad2deg(phase_angle), 3),
        "elongation_deg": _round(elongation, 3),
        "phase_name": [phase_name(value) for value in elongation],
        "subsolar_earth": point(subsolar_lat, subsolar_lon),
        "sublunar_earth": point(sublunar_lat, sublunar_lon),
        "moon_libration": point(libration_lat, libration_lon),
        "subsolar_moon": point(moon_sun_lat, moon_sun_lon),
        "phases": phases,
        "moon_track": {"offset_s": _round(moon_offsets * DAY_S, 0), "km": _round(moon_track, 0)},
        "earth_track": {
            "offset_s": _round(earth_offsets * DAY_S, 0),
            "km": _round(earth_track, 0),
        },
        "radii_km": {
            "earth": EARTH_EQUATORIAL_RADIUS_KM,
            "moon": MOON_RADIUS_KM,
            "sun": SUN_RADIUS_KM,
        },
        "au_km": AU_KM,
        "frame": (
            "Mean ecliptic and equinox of J2000 axes (x toward the March equinox, z toward "
            "ecliptic north). Geocentric positions start at Earth's centre and heliocentric "
            "positions at the Sun's centre. Distances in km, angles in degrees, times UTC. "
            "Orientation matrices turn body-fixed vectors into these axes: "
            "pole_matrix · Rz(rotation_angle)."
        ),
        "notices": [
            "Positions come from Astropy's built-in ephemeris and are geometric: light time and "
            "aberration are not applied. Earth and the Sun (ERFA epv00) agree with JPL "
            "Horizons to about a kilometre; the Moon (ERFA moon98, a truncated lunar theory) "
            "to about 50 km in distance and a few arcseconds in direction.",
            "Lunar phase times agree with published almanac times to within about two minutes.",
            "Earth's orientation uses IAU 2006/2000A precession-nutation with UT1 taken as "
            "UTC and no polar motion: the globe can be off by up to 0.9 s of rotation, "
            "about 0.4 km at the equator.",
            "The Moon's orientation is the IAU mean-Earth/polar-axis model with its periodic "
            "terms, so it includes the libration that lets us see about 59% of the surface.",
            "Sub-solar and sub-lunar points are where the Sun or Moon is straight overhead as "
            "seen from Earth's centre; their latitude equals the body's declination.",
            "Surface maps: NASA Blue Marble (Earth, cloud-free) and the NASA LRO LROC colour "
            "mosaic (Moon). Bodies are drawn as spheres with their equatorial or mean radius.",
        ],
    }
