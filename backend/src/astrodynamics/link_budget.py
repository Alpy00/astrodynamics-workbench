"""Can the data of a satellite reach the ground? A radio link budget along every pass.

Passes and distances come from ``ground_tracks``: a two-body orbit in the mean-of-epoch axes of
``EarthOrbit``, WGS84 stations and Earth-fixed satellite positions. Distances are km, angles deg,
times seconds from the epoch. Powers are W or dBW, gains dBi, losses positive dB and rates bit/s.

The budget is a downlink at one fixed data rate. The satellite antenna is taken to point at the
station, and every station has the same dish and receiver.
"""

from dataclasses import dataclass

import numpy as np

from astrodynamics.constants import AU_KM
from astrodynamics.earth_labs import EarthOrbit, parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_network import Station, check_network
from astrodynamics.ground_tracks import (
    access_grid,
    find_access_windows,
    station_observables,
    terrestrial_positions,
)
from astrodynamics.windows import Window, merge_windows, total_seconds, windows_above

LIGHT_SPEED_KM_S = 299_792.458
BOLTZMANN_J_K = 1.380649e-23
# The air loss grows as 1/sin(elevation), which only holds above about 5 deg.
LOWEST_ELEVATION_DEG = 5.0
SAMPLE_STEP_S = 5.0
SHOWN_SAMPLES = 61
# Heights above the ground (km) to compare the same radio with. Mars: difference of the two mean
# distances from the Sun, which is a typical close approach.
FAR_PLACES = (("A TV satellite", 35_786.0), ("The Moon", 384_400.0), ("Mars", 0.524 * AU_KM))


def decibel(ratio):
    return 10 * np.log10(ratio)


@dataclass(frozen=True)
class RadioLink:
    """Transmitter on the satellite, dish and receiver on the ground, and the data they carry."""

    frequency_ghz: float = 2.25
    transmitter_power_w: float = 0.5
    satellite_antenna_gain_dbi: float = 6.0
    dish_diameter_m: float = 1.2
    dish_efficiency: float = 0.55
    system_noise_k: float = 150.0
    zenith_loss_db: float = 0.1
    other_losses_db: float = 3.0
    data_rate_bps: float = 5e6
    required_ebn0_db: float = 4.5
    required_margin_db: float = 3.0

    def validate(self) -> "RadioLink":
        limits = {
            "frequency_ghz": (0.1, 100),
            "transmitter_power_w": (1e-6, 1e6),
            "satellite_antenna_gain_dbi": (-30, 80),
            "dish_diameter_m": (0.05, 500),
            "dish_efficiency": (0.05, 1),
            "system_noise_k": (2, 1e5),
            "zenith_loss_db": (0, 50),
            "other_losses_db": (0, 60),
            "data_rate_bps": (0.01, 1e12),
            "required_ebn0_db": (-1.59, 40),
            "required_margin_db": (0, 40),
        }
        for name, (low, high) in limits.items():
            value = getattr(self, name)
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{name} must lie between {low} and {high}.")
        if self.dish_diameter_m < self.wavelength_m:
            raise ValidationError(
                f"The dish must be at least one wavelength wide, here {self.wavelength_m:.2f} m."
            )
        return self

    @property
    def wavelength_m(self) -> float:
        return LIGHT_SPEED_KM_S / self.frequency_ghz / 1e6

    @property
    def dish_gain_dbi(self) -> float:
        """Gain of a round dish: efficiency (pi D / wavelength)^2."""
        return float(
            decibel(self.dish_efficiency * (np.pi * self.dish_diameter_m / self.wavelength_m) ** 2)
        )

    @property
    def beam_width_deg(self) -> float:
        """Half-power beam width by the usual rule of thumb, 70 deg wavelength / D."""
        return 70 * self.wavelength_m / self.dish_diameter_m

    @property
    def eirp_dbw(self) -> float:
        """Power that a transmitter radiating evenly would need to look as strong."""
        return float(decibel(self.transmitter_power_w)) + self.satellite_antenna_gain_dbi

    def spreading_loss_db(self, range_km):
        """Free-space loss (4 pi r / wavelength)^2."""
        return 2 * decibel(4 * np.pi * np.asarray(range_km) * 1000 / self.wavelength_m)

    def air_loss_db(self, elevation_deg):
        """Clear-air loss straight up, stretched along the slanted path through a flat layer."""
        return self.zenith_loss_db / np.sin(np.radians(elevation_deg))

    def received_dbw(self, range_km, elevation_deg):
        return (
            self.eirp_dbw
            - self.spreading_loss_db(range_km)
            - self.air_loss_db(elevation_deg)
            - self.other_losses_db
            + self.dish_gain_dbi
        )

    @property
    def noise_dbw_hz(self) -> float:
        """Noise density k T."""
        return float(decibel(BOLTZMANN_J_K * self.system_noise_k))

    def rate_limit_db(self, range_km, elevation_deg):
        """Highest data rate that keeps the wanted margin, as 10 log10 of bit/s."""
        density = self.received_dbw(range_km, elevation_deg) - self.noise_dbw_hz
        return density - self.required_ebn0_db - self.required_margin_db

    def margin_db(self, range_km, elevation_deg):
        """Signal left over after the needed Eb/N0. The wanted margin is not taken off."""
        limit = self.rate_limit_db(range_km, elevation_deg)
        return limit + self.required_margin_db - decibel(self.data_rate_bps)

    def budget(self, range_km: float, elevation_deg: float) -> dict:
        """Every line of the budget at one moment, in dB."""
        received = float(self.received_dbw(range_km, elevation_deg))
        density = received - self.noise_dbw_hz
        return {
            "range_km": float(range_km),
            "elevation_deg": float(elevation_deg),
            "transmitter_dbw": float(decibel(self.transmitter_power_w)),
            "satellite_antenna_db": self.satellite_antenna_gain_dbi,
            "spreading_loss_db": float(self.spreading_loss_db(range_km)),
            "air_loss_db": float(self.air_loss_db(elevation_deg)),
            "other_losses_db": self.other_losses_db,
            "dish_gain_db": self.dish_gain_dbi,
            "received_dbw": received,
            "noise_dbw_hz": self.noise_dbw_hz,
            "signal_to_noise_density_dbhz": density,
            "data_rate_db": float(decibel(self.data_rate_bps)),
            "ebn0_db": density - float(decibel(self.data_rate_bps)),
            "required_ebn0_db": self.required_ebn0_db,
            "margin_db": float(self.margin_db(range_km, elevation_deg)),
        }


def rate_study(times: np.ndarray, limits: np.ndarray, rates_bps: np.ndarray) -> np.ndarray:
    """Seconds during which each fixed rate gets through.

    ``limits`` are the highest rates (dB bit/s) at ``times``. They run straight between two samples.
    A NaN time separates two contacts.
    """
    span = np.diff(times)
    joined = np.isfinite(span) & (span > 0)
    span, a, b = span[joined], limits[:-1][joined], limits[1:][joined]
    low, high = np.minimum(a, b), np.maximum(a, b)
    wanted = decibel(np.asarray(rates_bps, dtype=float))[:, None]
    with np.errstate(divide="ignore", invalid="ignore"):
        share = np.where(high > low, (high - wanted) / (high - low), high >= wanted)
    return np.clip(share, 0, 1) @ span


def _contact_samples(orbit: EarthOrbit, stations: list[Station], link: RadioLink, contact):
    """Best rate limit of all stations at common times. A NaN row ends each contact."""
    # At most about 9000 samples, also for a satellite that never sets.
    step = max(SAMPLE_STEP_S, total_seconds(contact) / 9000)
    pieces = [np.linspace(a, b, max(9, int(np.ceil((b - a) / step)) + 1)) for a, b in contact]
    times = np.concatenate(pieces)
    positions = terrestrial_positions(orbit, times)
    best = np.full(len(times), -np.inf)
    for _, station in stations:
        elevation, _, ranges = station_observables(positions, station)
        # Rounding must not hide the first and the last sample of a pass.
        seen = elevation >= station.minimum_elevation_deg - 1e-3
        limit = link.rate_limit_db(ranges[seen], elevation[seen])
        best[seen] = np.maximum(best[seen], limit)
    # Where two passes only touch, the edge can miss both masks by a rounding error.
    best = np.where(np.isfinite(best), best, np.nanmin(best[np.isfinite(best)]))
    ends = np.cumsum([len(piece) for piece in pieces])
    return np.insert(times, ends, np.nan), np.insert(best, ends, np.nan)


def _rates(times: np.ndarray, limits: np.ndarray, link: RadioLink) -> dict:
    """Data against the fixed rate, the best fixed rate, and a rate that follows the signal."""
    known = limits[np.isfinite(limits)]
    lowest, highest = 10 ** (known.min() / 10), 10 ** (known.max() / 10)
    fine = np.geomspace(lowest, highest, 1200)
    carried = fine * rate_study(times, limits, fine)
    best = int(np.argmax(carried))
    top = min(max(1.08 * highest, 1.05 * link.data_rate_bps), 2.5 * highest)
    shown = np.linspace(0, top, 161)[1:]
    speed = 10 ** (limits / 10)
    span = np.diff(times)
    follow = np.where(np.isfinite(span), span * (speed[:-1] + speed[1:]) / 2, 0)
    return {
        "always_bps": float(lowest),
        "highest_bps": float(highest),
        "best_bps": float(fine[best]),
        "best_bits": float(carried[best]),
        "following_bits": float(np.nansum(follow)),
        "curve": {
            "rate_bps": np.concatenate([[0], shown]).tolist(),
            "bits": np.concatenate([[0], shown * rate_study(times, limits, shown)]).tolist(),
        },
    }


def _pass(orbit: EarthOrbit, station, link: RadioLink, found: dict) -> dict:
    """One pass with the times at which the wanted margin is there, and samples to draw."""
    start, end = found["start_s"], found["end_s"]

    def margin(times):
        elevation, _, ranges = station_observables(terrestrial_positions(orbit, times), station)
        # Rise and set are known to 0.01 s, so the elevation there can be a hair below the mask.
        return link.margin_db(ranges, np.maximum(elevation, station.minimum_elevation_deg))

    count = int(np.clip(np.ceil((end - start) / SAMPLE_STEP_S), 24, 900)) + 1
    good = windows_above(margin, np.linspace(start, end, count), link.required_margin_db)
    times = np.linspace(start, end, SHOWN_SAMPLES)
    positions = terrestrial_positions(orbit, times)
    elevation, _, ranges = station_observables(positions, station)
    elevation = np.maximum(elevation, station.minimum_elevation_deg)
    margins = link.margin_db(ranges, elevation)
    # Data so far at each drawn moment.
    done = [sum(max(0.0, min(t, b) - a) for a, b in good) * link.data_rate_bps for t in times]
    top = int(np.argmax(elevation))
    return {
        "start_s": start,
        "end_s": end,
        "start_utc": found["start_utc"],
        "peak_elevation_deg": found["peak_elevation_deg"],
        "good_windows": good,
        "good_s": total_seconds(good),
        "bits": total_seconds(good) * link.data_rate_bps,
        "samples": {
            "elapsed_s": np.round(times, 2).tolist(),
            "position_km": np.round(positions, 1).tolist(),
            "range_km": np.round(ranges, 1).tolist(),
            "elevation_deg": np.round(elevation, 2).tolist(),
            "margin_db": np.round(margins, 3).tolist(),
            "bits": np.round(done).tolist(),
        },
        "budget_low": link.budget(ranges[0], elevation[0]),
        "budget_high": link.budget(ranges[top], elevation[top]),
    }


def analyze_link(orbit: EarthOrbit, stations: list[Station], link: RadioLink) -> dict:
    """Margin and data of every pass, the total of all stations, and what would improve it.

    Data counts only while the margin is at least ``required_margin_db``. The satellite sends one
    stream, so a second that two stations receive counts once.
    """
    check_network(orbit, stations)
    link.validate()
    for name, station in stations:
        if station.minimum_elevation_deg < LOWEST_ELEVATION_DEG:
            raise ValidationError(
                f"The lowest angle of {name} must be at least {LOWEST_ELEVATION_DEG:.0f} deg here."
            )
    duration = orbit.duration_hours * 3600
    grid = access_grid(orbit)
    passes = [
        [_pass(orbit, station, link, found) for found in find_access_windows(orbit, station, grid)]
        for _, station in stations
    ]

    def join(chosen: list[int]) -> tuple[list[Window], list[Window]]:
        own = [item for index in chosen for item in passes[index]]
        contact = merge_windows([(p["start_s"], p["end_s"]) for p in own], duration)
        good = merge_windows([pair for p in own for pair in p["good_windows"]], duration)
        return contact, good

    everyone = list(range(len(stations)))
    contact, good = join(everyone)
    rates = needs = None
    if contact:
        times, limits = _contact_samples(orbit, stations, link, contact)
        rates = _rates(times, limits, link)
        missing = float(decibel(link.data_rate_bps / rates["always_bps"]))
        needs = {
            "missing_db": missing,
            "dish_diameter_m": max(
                link.wavelength_m, link.dish_diameter_m * float(10 ** (missing / 20))
            ),
            "transmitter_power_w": link.transmitter_power_w * float(10 ** (missing / 10)),
        }
    seconds = total_seconds(good)
    result = []
    for index, ((name, station), own) in enumerate(zip(stations, passes, strict=True)):
        others = total_seconds(join([i for i in everyone if i != index])[1])
        result.append(
            {
                "name": name,
                "latitude_deg": station.latitude_deg,
                "longitude_deg": station.longitude_deg,
                "position_km": station.ecef().tolist(),
                "passes": own,
                "contact_s": sum(p["end_s"] - p["start_s"] for p in own),
                "good_s": sum(p["good_s"] for p in own),
                "added_bits": (seconds - others) * link.data_rate_bps,
            }
        )
    return {
        "stations": result,
        "contact_windows": contact,
        "good_windows": good,
        "contact_s": total_seconds(contact),
        "good_s": seconds,
        "total_bits": seconds * link.data_rate_bps,
        "rates": rates,
        "needs": needs,
        "far_places": [
            {
                "name": name,
                "range_km": distance,
                "light_time_s": distance / LIGHT_SPEED_KM_S,
                "rate_bps": float(10 ** (link.rate_limit_db(distance, 90.0) / 10)),
            }
            for name, distance in (
                ("This satellite overhead", orbit.perigee_altitude_km),
                *FAR_PLACES,
            )
        ],
        "radio": {
            "wavelength_m": link.wavelength_m,
            "dish_gain_dbi": link.dish_gain_dbi,
            "beam_width_deg": link.beam_width_deg,
            "eirp_dbw": link.eirp_dbw,
        },
        "duration_s": duration,
        "period_s": float(orbit.period_s),
        "epoch_utc": parse_epoch(orbit.epoch_utc).utc.isot + "Z",
        "frame": (
            "WGS84 stations and Earth-fixed satellite positions; IAU 2006/2000A Earth rotation. "
            "Straight-line distances at the moment of sending."
        ),
        "notices": [
            "The data rate is the useful one. Bits added for error correction come on top.",
            "The satellite antenna points at the station and the dish follows the satellite.",
            "The noise of the receiver does not change with the angle above the horizon.",
            "Air loss is for clear sky and grows as 1/sin(elevation). Rain can take far more.",
            "Radio licences and the bandwidth of the receiver can limit the speed much earlier.",
            "No hills, no interference and no shift of the frequency by the motion.",
            "The satellite always has data to send and finds the station without a delay.",
            "The orbit is two-body. A real one also turns slowly, by a few degrees a day.",
        ],
    }
