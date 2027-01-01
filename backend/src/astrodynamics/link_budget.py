"""Can the data of a satellite reach the ground? A radio link budget along every pass.

Passes and distances come from ``ground_tracks``: a two-body orbit in the mean-of-epoch axes of
``EarthOrbit``, WGS84 stations and Earth-fixed satellite positions. Distances are km, angles deg,
times seconds from the epoch. Powers are W or dBW, gains dBi, losses positive dB and rates bit/s.

The budget is a downlink at one fixed data rate, and every station has the same dish and receiver.
Four parts of the real world can be switched on: hills around a station (``horizon``), rain
(``rain``), a satellite antenna that does not follow the station, and a radio channel of limited
width. Without them the sky is clear, the land is flat and the antenna points perfectly.
"""

from dataclasses import dataclass, replace

import numpy as np

from astrodynamics.constants import AU_KM
from astrodynamics.earth_labs import EarthOrbit, parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_network import Station, check_network
from astrodynamics.ground_tracks import (
    GroundStation,
    access_grid,
    find_access_windows,
    station_observables,
    terrestrial_positions,
)
from astrodynamics.horizon import Horizon
from astrodynamics.rain import rain_loss_db, rain_noise_k
from astrodynamics.windows import (
    Window,
    merge_windows,
    overlap_windows,
    total_seconds,
    windows_above,
)

LIGHT_SPEED_KM_S = 299_792.458
BOLTZMANN_J_K = 1.380649e-23
# The air loss grows as 1/sin(elevation), which only holds above about 5 deg.
LOWEST_ELEVATION_DEG = 5.0
SAMPLE_STEP_S = 5.0
SHOWN_SAMPLES = 61
# Finer steps for the drawing of the sky, where the direction turns fast close to the zenith.
SKY_SAMPLES = 241
# Heights above the ground (km) to compare the same radio with. Mars: difference of the two mean
# distances from the Sun, which is a typical close approach.
# A channel is wider than its symbol rate by this share (EN 302 307-1 allows 0.20, 0.25 and 0.35).
ROLL_OFF = 0.25
# Radio waves pack bits into symbols. Useful bits per symbol and the ideal Es/N0 (dB) that each way
# needs: ETSI EN 302 307-1 V1.4.1, table 13, for one lost packet in ten million.
CODINGS = {
    "QPSK 1/4": (0.490243, -2.35),
    "QPSK 1/3": (0.656448, -1.24),
    "QPSK 2/5": (0.789412, -0.30),
    "QPSK 1/2": (0.988858, 1.00),
    "QPSK 3/5": (1.188304, 2.23),
    "QPSK 2/3": (1.322253, 3.10),
    "QPSK 3/4": (1.487473, 4.03),
    "QPSK 4/5": (1.587196, 4.68),
    "QPSK 5/6": (1.654663, 5.18),
    "QPSK 8/9": (1.766451, 6.20),
    "QPSK 9/10": (1.788612, 6.42),
    "8PSK 3/5": (1.779991, 5.50),
    "8PSK 2/3": (1.980636, 6.62),
    "8PSK 3/4": (2.228124, 7.91),
    "8PSK 5/6": (2.478562, 9.35),
    "8PSK 8/9": (2.646012, 10.69),
    "8PSK 9/10": (2.679207, 10.98),
    "16APSK 2/3": (2.637201, 8.97),
    "16APSK 3/4": (2.966728, 10.21),
    "16APSK 4/5": (3.165623, 11.03),
    "16APSK 5/6": (3.300184, 11.61),
    "16APSK 8/9": (3.523143, 12.89),
    "16APSK 9/10": (3.567342, 13.13),
    "32APSK 3/4": (3.703295, 12.73),
    "32APSK 4/5": (3.951571, 13.64),
    "32APSK 5/6": (4.119540, 14.28),
    "32APSK 8/9": (4.397854, 15.69),
    "32APSK 9/10": (4.453027, 16.05),
}
FAR_PLACES = (("A TV satellite", 35_786.0), ("The Moon", 384_400.0), ("Mars", 0.524 * AU_KM))


def decibel(ratio):
    return 10 * np.log10(ratio)


def off_axis_loss_db(angle_deg, gain_dbi: float):
    """Loss of a round antenna beside its axis, after the pattern of ITU-R S.672-4.

    The width of the beam follows from the peak gain, for an antenna of 55% efficiency. The main
    beam falls with the square of the angle, down to a first plateau of -20 dB. Farther out the
    pattern keeps falling until the gain is 0 dBi. S.672 describes narrow beams of large satellites,
    so for a small antenna this is a rough picture.
    """
    half = half_beam_deg(gain_dbi)
    x = np.asarray(angle_deg, dtype=float) / half
    far = np.minimum(25 * np.log10(np.maximum(x, 1)), max(20.0, gain_dbi))
    return np.where(x <= 2.58, np.minimum(3 * x**2, 20.0), np.where(x <= 6.32, 20.0, far))


def half_beam_deg(gain_dbi: float) -> float:
    """Angle (deg) from the axis at which half of the power is left."""
    return float(35 * np.pi * np.sqrt(0.55 / 10 ** (gain_dbi / 10)))


@dataclass(frozen=True)
class Look:
    """Where the satellite stands, seen from a station, and the station seen from the satellite."""

    range_km: np.ndarray
    elevation_deg: np.ndarray
    azimuth_deg: np.ndarray
    # Angle at the satellite between straight down and the station.
    off_nadir_deg: np.ndarray


def look_at(positions_km: np.ndarray, station) -> Look:
    elevation, azimuth, ranges = station_observables(positions_km, station)
    positions = np.atleast_2d(positions_km)
    toward = station.ecef() - positions
    cosine = -np.sum(toward * positions, axis=1) / (ranges * np.linalg.norm(positions, axis=1))
    return Look(ranges, elevation, azimuth, np.degrees(np.arccos(np.clip(cosine, -1, 1))))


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
    # "station" follows the station, "down" always looks straight down.
    antenna_aim: str = "station"
    aiming_error_deg: float = 0.0
    # Width of the radio channel. None has no limit.
    bandwidth_mhz: float | None = None
    # A name from CODINGS, or None for ``required_ebn0_db`` with ``bits_per_symbol``.
    coding: str | None = None
    bits_per_symbol: float = 1.0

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
            "aiming_error_deg": (0, 90),
            "bandwidth_mhz": (1e-6, 1e5),
            "bits_per_symbol": (0.01, 12),
        }
        for name, (low, high) in limits.items():
            value = getattr(self, name)
            if name == "bandwidth_mhz" and value is None:
                continue
            if not np.isfinite(value) or not low <= value <= high:
                raise ValidationError(f"{name} must lie between {low} and {high}.")
        if self.antenna_aim not in ("station", "down"):
            raise ValidationError("The antenna aims at the station or straight down.")
        if self.coding is not None and self.coding not in CODINGS:
            raise ValidationError("This coding is not in the list.")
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

    @property
    def packing(self) -> tuple[float, float]:
        """Useful bits per symbol and the Eb/N0 (dB) needed to read them."""
        if self.coding is None:
            return self.bits_per_symbol, self.required_ebn0_db
        bits, energy = CODINGS[self.coding]
        return bits, energy - float(decibel(bits))

    @property
    def fastest_bps(self) -> float:
        """Highest useful data rate that fits into the channel."""
        if self.bandwidth_mhz is None:
            return float("inf")
        return self.bandwidth_mhz * 1e6 / (1 + ROLL_OFF) * self.packing[0]

    def fitted(self) -> "RadioLink":
        """The same radio, slowed down where its data rate does not fit into the channel."""
        return replace(self, data_rate_bps=min(self.data_rate_bps, self.fastest_bps))

    def aiming_loss_db(self, off_nadir_deg=0.0):
        """Gain lost because the station is beside the axis. The error counts at its worst."""
        beside = np.asarray(off_nadir_deg) if self.antenna_aim == "down" else 0.0
        return off_axis_loss_db(beside + self.aiming_error_deg, self.satellite_antenna_gain_dbi)

    def received_dbw(self, range_km, elevation_deg, off_nadir_deg=0.0, rain_db=0.0):
        return (
            self.eirp_dbw
            - self.aiming_loss_db(off_nadir_deg)
            - self.spreading_loss_db(range_km)
            - self.air_loss_db(elevation_deg)
            - rain_db
            - self.other_losses_db
            + self.dish_gain_dbi
        )

    def noise_dbw_hz(self, rain_db=0.0):
        """Noise density k T. Rain adds its own glow to the noise of a clear sky."""
        return decibel(BOLTZMANN_J_K * (self.system_noise_k + rain_noise_k(rain_db)))

    def rate_limit_db(self, range_km, elevation_deg, off_nadir_deg=0.0, rain_db=0.0):
        """Highest data rate that keeps the wanted margin, as 10 log10 of bit/s.

        The width of the channel is not part of this limit.
        """
        received = self.received_dbw(range_km, elevation_deg, off_nadir_deg, rain_db)
        density = received - self.noise_dbw_hz(rain_db)
        return density - self.packing[1] - self.required_margin_db

    def margin_db(self, range_km, elevation_deg, off_nadir_deg=0.0, rain_db=0.0):
        """Signal left over after the needed Eb/N0. The wanted margin is not taken off."""
        limit = self.rate_limit_db(range_km, elevation_deg, off_nadir_deg, rain_db)
        return limit + self.required_margin_db - decibel(self.data_rate_bps)

    def budget(
        self,
        range_km: float,
        elevation_deg: float,
        off_nadir_deg: float = 0.0,
        rain_db: float = 0.0,
    ) -> dict:
        """Every line of the budget at one moment, in dB."""
        received = float(self.received_dbw(range_km, elevation_deg, off_nadir_deg, rain_db))
        noise = float(self.noise_dbw_hz(rain_db))
        density = received - noise
        return {
            "range_km": float(range_km),
            "elevation_deg": float(elevation_deg),
            "off_nadir_deg": float(off_nadir_deg),
            "transmitter_dbw": float(decibel(self.transmitter_power_w)),
            "satellite_antenna_db": self.satellite_antenna_gain_dbi,
            "aiming_loss_db": float(self.aiming_loss_db(off_nadir_deg)),
            "spreading_loss_db": float(self.spreading_loss_db(range_km)),
            "air_loss_db": float(self.air_loss_db(elevation_deg)),
            "rain_loss_db": float(rain_db),
            "other_losses_db": self.other_losses_db,
            "dish_gain_db": self.dish_gain_dbi,
            "received_dbw": received,
            "noise_dbw_hz": noise,
            "signal_to_noise_density_dbhz": density,
            "data_rate_db": float(decibel(self.data_rate_bps)),
            "ebn0_db": density - float(decibel(self.data_rate_bps)),
            "required_ebn0_db": self.packing[1],
            "margin_db": float(self.margin_db(range_km, elevation_deg, off_nadir_deg, rain_db)),
        }


@dataclass(frozen=True)
class Surroundings:
    """What stands around a station: its skyline, the height of the ground, and rain.

    ``height_known`` is false when the height is only a stand-in for an unknown one.
    """

    horizon: Horizon | None = None
    height_km: float = 0.0
    rain_mm_h: float = 0.0
    height_known: bool = True

    def validate(self) -> "Surroundings":
        if self.horizon is not None:
            self.horizon.validate()
        rain_loss_db(self.rain_mm_h, 10, 90, 0)
        if not np.isfinite(self.height_km) or not -0.5 <= self.height_km <= 9:
            raise ValidationError("The ground must lie between -0.5 and 9 km.")
        return self


OPEN = Surroundings()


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


@dataclass(frozen=True)
class _Receiver:
    """One station with everything around it."""

    station: GroundStation
    around: Surroundings

    def rain_db(self, link: RadioLink, elevation_deg):
        around, station = self.around, self.station
        return rain_loss_db(
            around.rain_mm_h,
            link.frequency_ghz,
            elevation_deg,
            station.latitude_deg,
            around.height_km,
        )

    def limit_db(self, link: RadioLink, look: Look):
        elevation = np.maximum(look.elevation_deg, self.station.minimum_elevation_deg)
        rain = self.rain_db(link, elevation)
        return link.rate_limit_db(look.range_km, elevation, look.off_nadir_deg, rain)

    def clearance_deg(self, look: Look):
        """Angle between the satellite and the hill below it."""
        if self.around.horizon is None:
            return np.full(len(look.elevation_deg), 90.0)
        return look.elevation_deg - self.around.horizon.at(look.azimuth_deg)


def _samples(orbit: EarthOrbit, receivers: list[_Receiver], contact: list[Window]):
    """Common times during contact, and how every station sees the satellite then."""
    # At most about 9000 samples, also for a satellite that never sets.
    step = max(SAMPLE_STEP_S, total_seconds(contact) / 9000)
    pieces = [np.linspace(a, b, max(9, int(np.ceil((b - a) / step)) + 1)) for a, b in contact]
    times = np.concatenate(pieces)
    positions = terrestrial_positions(orbit, times)
    ends = np.cumsum([len(piece) for piece in pieces])
    return times, ends, [look_at(positions, receiver.station) for receiver in receivers]


def _best_limit(samples, receivers: list[_Receiver], link: RadioLink, hills: bool = True):
    """Best rate limit of all stations at the sampled times. A NaN row ends each contact."""
    times, ends, looks = samples
    limits, free = [], []
    for receiver, look in zip(receivers, looks, strict=True):
        limits.append(receiver.limit_db(link, look))
        above = look.elevation_deg - receiver.station.minimum_elevation_deg
        free.append(np.minimum(above, receiver.clearance_deg(look)) if hills else above)
    limits, free = np.array(limits), np.array(free)
    # Rounding must not hide the first and the last sample of a contact. Where no station sees the
    # satellite by a hair, the one that comes closest to it counts.
    seen = (free >= -1e-3) | (free == free.max(axis=0))
    best = np.where(seen, limits, -np.inf).max(axis=0)
    return np.insert(times, ends, np.nan), np.insert(best, ends, np.nan)


def _rates(times: np.ndarray, limits: np.ndarray, link: RadioLink) -> dict:
    """Data against the fixed rate, the best fixed rate, and a rate that follows the signal."""
    known = limits[np.isfinite(limits)]
    lowest, highest = 10 ** (known.min() / 10), 10 ** (known.max() / 10)
    cap = link.fastest_bps
    fine = np.geomspace(min(lowest, cap), min(highest, cap), 1200)
    carried = fine * rate_study(times, limits, fine)
    best = int(np.argmax(carried))
    top = min(max(1.08 * highest, 1.05 * link.data_rate_bps), 2.5 * highest, cap)
    shown = np.linspace(0, top, 161)[1:]
    speed = np.minimum(10 ** (limits / 10), cap)
    span = np.diff(times)
    follow = np.where(np.isfinite(span), span * (speed[:-1] + speed[1:]) / 2, 0)
    return {
        "always_bps": float(min(lowest, cap)),
        "highest_bps": float(min(highest, cap)),
        "weakest_bps": float(lowest),
        "best_bps": float(fine[best]),
        "best_bits": float(carried[best]),
        "following_bits": float(np.nansum(follow)),
        "curve": {
            "rate_bps": np.concatenate([[0], shown]).tolist(),
            "bits": np.concatenate([[0], shown * rate_study(times, limits, shown)]).tolist(),
        },
    }


def _codings(times: np.ndarray, limits: np.ndarray, link: RadioLink) -> dict | None:
    """Data that every coding brings when it fills the channel, and when the radio switches."""
    if link.bandwidth_mhz is None:
        return None
    symbols = link.bandwidth_mhz * 1e6 / (1 + ROLL_OFF)
    # The limit was found for one coding. Without its Eb/N0 it is the density C/N0 above margin.
    density = limits + link.packing[1]
    options, switching, reached = [], 0.0, 0.0
    for name, (bits, energy) in CODINGS.items():
        seconds = float(rate_study(times, density - energy, [symbols])[0])
        options.append(
            {
                "name": name,
                "rate_bps": bits * symbols,
                "seconds": seconds,
                "bits": bits * symbols * seconds,
            }
        )
    # The radio always uses the densest coding that gets through. Step up from the easiest one.
    for name, (bits, _) in sorted(CODINGS.items(), key=lambda item: item[1][1]):
        if bits > reached:
            seconds = next(option["seconds"] for option in options if option["name"] == name)
            switching += (bits - reached) * symbols * seconds
            reached = bits
    best = max(options, key=lambda option: option["bits"])
    return {
        "symbol_rate_hz": symbols,
        "options": options,
        "best": best["name"] if best["bits"] > 0 else None,
        "best_bits": best["bits"],
        "switching_bits": switching,
    }


def _pass(orbit: EarthOrbit, receiver: _Receiver, link: RadioLink, found: dict) -> dict:
    """One pass with the times at which the wanted margin is there, and samples to draw."""
    start, end = found["start_s"], found["end_s"]
    station = receiver.station

    def look(times) -> Look:
        return look_at(terrestrial_positions(orbit, times), station)

    count = int(np.clip(np.ceil((end - start) / SAMPLE_STEP_S), 24, 900)) + 1
    level = float(decibel(link.data_rate_bps))
    strong = windows_above(
        lambda t: receiver.limit_db(link, look(t)), np.linspace(start, end, count), level
    )
    clear = [(start, end)]
    if receiver.around.horizon is not None:
        # The skyline has a corner at every degree, so look more often than for the signal.
        dense = np.linspace(start, end, int(np.clip(np.ceil(end - start), 60, 3000)) + 1)
        clear = windows_above(lambda t: receiver.clearance_deg(look(t)), dense, 0.0)
    good = overlap_windows(strong, clear, end) if strong and clear else []
    times = np.linspace(start, end, SHOWN_SAMPLES)
    positions = terrestrial_positions(orbit, times)
    seen = look_at(positions, station)
    # Rise and set are known to 0.01 s, so the elevation there can be a hair below the mask.
    elevation = np.maximum(seen.elevation_deg, station.minimum_elevation_deg)
    rain = receiver.rain_db(link, elevation)
    margins = link.margin_db(seen.range_km, elevation, seen.off_nadir_deg, rain)
    free = [any(a - 0.02 <= t <= b + 0.02 for a, b in clear) for t in times]
    # The two budgets come from moments without a hill in the way, if there are any.
    open_view = np.flatnonzero(free) if any(free) else np.arange(len(times))
    # Data so far at each drawn moment.
    done = [sum(max(0.0, min(t, b) - a) for a, b in good) * link.data_rate_bps for t in times]

    def budget(at: int) -> dict:
        return link.budget(seen.range_km[at], elevation[at], seen.off_nadir_deg[at], rain[at])

    fine = look(np.linspace(start, end, SKY_SAMPLES)) if receiver.around.horizon else None
    return {
        "start_s": start,
        "end_s": end,
        "start_utc": found["start_utc"],
        "peak_elevation_deg": found["peak_elevation_deg"],
        "clear_windows": clear,
        "clear_s": total_seconds(clear),
        "good_windows": good,
        "good_s": total_seconds(good),
        "bits": total_seconds(good) * link.data_rate_bps,
        "samples": {
            "elapsed_s": np.round(times, 2).tolist(),
            "position_km": np.round(positions, 1).tolist(),
            "range_km": np.round(seen.range_km, 1).tolist(),
            "elevation_deg": np.round(elevation, 2).tolist(),
            "azimuth_deg": np.round(seen.azimuth_deg, 2).tolist(),
            "clear": free,
            "margin_db": np.round(margins, 3).tolist(),
            "bits": np.round(done).tolist(),
        },
        "sky": {
            "azimuth_deg": np.round(fine.azimuth_deg, 2).tolist(),
            "elevation_deg": np.round(fine.elevation_deg, 2).tolist(),
        }
        if fine
        else None,
        "budget_low": budget(int(open_view[0])),
        "budget_high": budget(int(open_view[np.argmax(elevation[open_view])])),
    }


def _effects(samples, clear_samples, receivers, asked: RadioLink) -> dict | None:
    """Data of a perfect day, and what is left after each part of the real world joins in.

    The parts come in a fixed order, each on top of the ones before. Values come from samples
    every few seconds, so they can differ from the solved passes by a fraction of a percent.
    """
    ideal = replace(asked, antenna_aim="station", aiming_error_deg=0.0, bandwidth_mhz=None)
    dry = [replace(item, around=replace(item.around, rain_mm_h=0.0)) for item in receivers]
    hills = any(item.around.horizon is not None for item in receivers)

    def bits(link: RadioLink, chosen: list[_Receiver], behind_hills: bool) -> float:
        use = clear_samples if behind_hills else samples
        if use is None:
            return 0.0
        times, limits = _best_limit(use, chosen, link, behind_hills)
        rate = min(link.data_rate_bps, link.fastest_bps)
        return float(rate * rate_study(times, limits, [rate])[0])

    steps = []
    if hills:
        steps.append({"name": "hills", "bits": bits(ideal, dry, True)})
    aimed = replace(asked, bandwidth_mhz=None)
    if asked.antenna_aim != "station" or asked.aiming_error_deg > 0:
        steps.append({"name": "aim", "bits": bits(aimed, dry, hills)})
    if any(item.around.rain_mm_h > 0 for item in receivers):
        steps.append({"name": "rain", "bits": bits(aimed, receivers, hills)})
    if asked.bandwidth_mhz is not None:
        steps.append({"name": "channel", "bits": bits(asked, receivers, hills)})
    return {"ideal_bits": bits(ideal, dry, False), "steps": steps} if steps else None


def analyze_link(
    orbit: EarthOrbit,
    stations: list[Station],
    link: RadioLink,
    surroundings: list[Surroundings] | None = None,
) -> dict:
    """Margin and data of every pass, the total of all stations, and what would improve it.

    Data counts only while the margin is at least ``required_margin_db`` and no hill is in the way.
    The satellite sends one stream, so a second that two stations receive counts once. Where the
    data rate does not fit into the channel, the satellite sends as fast as the channel allows.
    """
    check_network(orbit, stations)
    asked = link.validate()
    link = asked.fitted()
    around = surroundings or [OPEN] * len(stations)
    receivers = [
        _Receiver(station, place.validate())
        for (_, station), place in zip(stations, around, strict=True)
    ]
    for name, station in stations:
        if station.minimum_elevation_deg < LOWEST_ELEVATION_DEG:
            raise ValidationError(
                f"The lowest angle of {name} must be at least {LOWEST_ELEVATION_DEG:.0f} deg here."
            )
    duration = orbit.duration_hours * 3600
    grid = access_grid(orbit)
    passes = [
        [
            _pass(orbit, receiver, link, found)
            for found in find_access_windows(orbit, receiver.station, grid)
        ]
        for receiver in receivers
    ]

    def join(chosen: list[int], name: str) -> list[Window]:
        own = [pair for index in chosen for item in passes[index] for pair in item[name]]
        return merge_windows(own, duration)

    everyone = list(range(len(stations)))
    contact, good = join(everyone, "clear_windows"), join(everyone, "good_windows")
    above = merge_windows([(p["start_s"], p["end_s"]) for own in passes for p in own], duration)
    rates = needs = codings = None
    clear_samples = _samples(orbit, receivers, contact) if contact else None
    if contact:
        times, limits = _best_limit(clear_samples, receivers, link)
        rates = _rates(times, limits, link)
        codings = _codings(times, limits, link)
        missing = float(decibel(link.data_rate_bps / rates.pop("weakest_bps")))
        needs = {
            "missing_db": missing,
            "dish_diameter_m": max(
                link.wavelength_m, link.dish_diameter_m * float(10 ** (missing / 20))
            ),
            "transmitter_power_w": link.transmitter_power_w * float(10 ** (missing / 10)),
        }
    hilly = any(item.around.horizon is not None for item in receivers)
    samples = _samples(orbit, receivers, above) if above and hilly else clear_samples
    seconds = total_seconds(good)
    effects = _effects(samples, clear_samples, receivers, asked) if above else None
    if effects:
        # The last step is the study itself, which solved every pass exactly.
        effects["steps"][-1]["bits"] = seconds * link.data_rate_bps
    result = []
    for index, ((name, station), own, place) in enumerate(
        zip(stations, passes, around, strict=True)
    ):
        others = total_seconds(join([i for i in everyone if i != index], "good_windows"))
        skyline = place.horizon
        result.append(
            {
                "name": name,
                "latitude_deg": station.latitude_deg,
                "longitude_deg": station.longitude_deg,
                "position_km": station.ecef().tolist(),
                "passes": own,
                "contact_s": sum(p["clear_s"] for p in own),
                "hidden_s": sum(p["end_s"] - p["start_s"] - p["clear_s"] for p in own),
                "good_s": sum(p["good_s"] for p in own),
                "added_bits": (seconds - others) * link.data_rate_bps,
                "rain_mm_h": place.rain_mm_h,
                "skyline": {
                    "angles_deg": list(skyline.angles_deg),
                    "highest_deg": float(max(skyline.angles_deg)),
                    "highest_azimuth_deg": float(
                        np.argmax(skyline.angles_deg) * 360 / len(skyline.angles_deg)
                    ),
                    "ground_m": skyline.ground_m,
                }
                if skyline
                else None,
            }
        )
    bits, needed_ebn0 = link.packing
    return {
        "stations": result,
        "contact_windows": contact,
        "good_windows": good,
        "contact_s": total_seconds(contact),
        "hidden_s": total_seconds(above) - total_seconds(contact),
        "good_s": seconds,
        "total_bits": seconds * link.data_rate_bps,
        "rates": rates,
        "needs": needs,
        "codings": codings,
        "effects": effects,
        "far_places": [
            {
                "name": name,
                "range_km": distance,
                "light_time_s": distance / LIGHT_SPEED_KM_S,
                "rate_bps": min(float(10 ** (above / 10)), link.fastest_bps),
            }
            for name, distance in (
                ("This satellite overhead", orbit.perigee_altitude_km),
                *FAR_PLACES,
            )
            for above in [link.rate_limit_db(distance, 90.0)]
        ],
        "radio": {
            "wavelength_m": link.wavelength_m,
            "dish_gain_dbi": link.dish_gain_dbi,
            "beam_width_deg": link.beam_width_deg,
            "eirp_dbw": link.eirp_dbw,
            "satellite_beam_deg": 2 * half_beam_deg(link.satellite_antenna_gain_dbi),
            "asked_bps": asked.data_rate_bps,
            "sent_bps": link.data_rate_bps,
            "fastest_bps": link.fastest_bps if link.bandwidth_mhz is not None else None,
            "bits_per_symbol": bits,
            "required_ebn0_db": needed_ebn0,
            "channel_mhz": link.data_rate_bps / bits * (1 + ROLL_OFF) / 1e6,
        },
        "duration_s": duration,
        "period_s": float(orbit.period_s),
        "epoch_utc": parse_epoch(orbit.epoch_utc).utc.isot + "Z",
        "frame": (
            "WGS84 stations and Earth-fixed satellite positions; IAU 2006/2000A Earth rotation. "
            "Straight-line distances at the moment of sending. Azimuth counts from north to east."
        ),
        "notices": _notices(link, receivers),
    }


def _notices(link: RadioLink, receivers: list[_Receiver]) -> list[str]:
    """What the model leaves out, for the parts that are switched on."""
    rain = any(item.around.rain_mm_h > 0 for item in receivers)
    hills = any(item.around.horizon is not None for item in receivers)
    unknown = any(item.around.rain_mm_h > 0 and not item.around.height_known for item in receivers)
    height = [
        "The height of a place of your own is not known, so its rain is that of sea level. On a "
        "mountain the radio crosses less rain. Switch the hills on to read the height."
    ]
    return [
        *(height if unknown else []),
        "The data rate is the useful one. Bits added for error correction come on top.",
        "Clear-air loss grows as 1/sin(elevation).",
        "The rain stays the same during the whole study. The ITU method behind it describes the "
        "heaviest rain of a year, so one shower can cost clearly less or more."
        if rain
        else "The sky is dry. Rain is a switch, and matters most above about 10 GHz.",
        "Hills come from an open height map with cells of about 60 to 230 m. Sharp peaks can "
        "stand up to a degree higher, and tall buildings or forests can look like hills. The "
        "nearest 500 m are left out."
        if hills
        else "The land is flat. Hills are a switch.",
        "The antenna on the satellite looks straight down. Its pattern is a rough textbook shape."
        if link.antenna_aim == "down"
        else "The antenna on the satellite follows the station.",
        "Codings are the ideal ones of the DVB-S2 standard. Real receivers need about 1 dB more."
        if link.coding
        else "The needed Eb/N0 is an input and must fit the coding of the radio.",
        "No interference, no radio licence and no shift of the frequency by the motion.",
        "The satellite always has data to send and finds the station without a delay.",
        "The orbit is two-body. A real one also turns slowly, by a few degrees a day.",
    ]
