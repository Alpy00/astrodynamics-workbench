"""Moon mission Δv and mass budget: transfer, lunar orbit insertion, descent and landing.

The budget joins two existing calculations and closes the mass loop around them:

* ``lunar_transfer.design_lunar_transfer`` (direct transfer, point-mass Earth, Moon and Sun)
  gives TLI, C3, flight time and the LOI burn into a circular lunar orbit.
* ``lunar_landing.plan_lunar_landing`` (DOI, guided braking and terminal descent) gives the
  descent Δv for the actual vehicle mass and thrust.

Mass model (per stage): inert mass = fixed dry mass + tank fraction x propellant. For a stage
of exhaust speed c = Isp g0 carrying a payload P with Δv, the mass ratio R = exp(Δv / c) gives

    propellant = (R - 1)(P + D) / (1 - (R - 1) f),

which is feasible only while (R - 1) f < 1. With two stages the lander is sized first and
becomes the payload of the carrier stage (staged rocket equation). Landing Δv depends on
the lander's mass through its thrust-to-weight ratio, so the loop repeats until the descent
Δv changes by less than 1 m/s.

Units: Δv m/s in the output (km/s inside the transfer and landing modules), masses kg,
Isp s, time UTC.
"""

from copy import deepcopy
from dataclasses import dataclass
from functools import lru_cache

import numpy as np
from astropy.time import TimeDelta

from astrodynamics.constants import STANDARD_GRAVITY_KM_S2
from astrodynamics.earth_labs import MOON_MU, parse_epoch
from astrodynamics.exceptions import ValidationError
from astrodynamics.lunar_landing import MOON_RADIUS_KM, LandingDesign, plan_lunar_landing
from astrodynamics.lunar_transfer import TransferDesign, design_lunar_transfer

MAX_ITERATIONS = 6
CONVERGED_M_S = 1.0
MOON_GRAVITY_M_S2 = MOON_MU / MOON_RADIUS_KM**2 * 1000


@dataclass(frozen=True)
class MissionDesign:
    """Departure, orbits, landing site, payload, stage technology and margins."""

    departure_utc: str = "2027-03-08T06:00:00Z"
    parking_altitude_km: float = 200.0
    parking_inclination_deg: float = 28.5
    lunar_altitude_km: float = 100.0
    direct_days: float = 4.5
    loiter_days: float = 2.0
    site_latitude_deg: float = 0.674
    site_longitude_deg: float = 23.473
    payload_kg: float = 100.0
    architecture: str = "single"
    lander_dry_kg: float = 300.0
    carrier_dry_kg: float = 150.0
    tank_fraction: float = 0.10
    isp_s: float = 320.0
    thrust_to_weight: float = 1.8
    tcm_m_s: float = 30.0
    hover_s: float = 30.0
    margin_percent: float = 5.0
    launcher_capacity_kg: float = 2500.0

    def validate(self):
        numbers = [
            self.parking_altitude_km,
            self.parking_inclination_deg,
            self.lunar_altitude_km,
            self.direct_days,
            self.loiter_days,
            self.site_latitude_deg,
            self.site_longitude_deg,
            self.payload_kg,
            self.lander_dry_kg,
            self.carrier_dry_kg,
            self.tank_fraction,
            self.isp_s,
            self.thrust_to_weight,
            self.tcm_m_s,
            self.hover_s,
            self.margin_percent,
            self.launcher_capacity_kg,
        ]
        if not np.all(np.isfinite(numbers)):
            raise ValidationError("Mission inputs must be finite numbers.")
        checks = (
            (20 <= self.lunar_altitude_km <= 500, "Lunar orbit altitude must be 20 to 500 km."),
            (0 <= self.loiter_days <= 30, "Time in lunar orbit must be 0 to 30 days."),
            (-90 <= self.site_latitude_deg <= 90, "Site latitude must be -90 to 90°."),
            (-180 <= self.site_longitude_deg <= 360, "Site longitude must be -180 to 360°."),
            (0 <= self.payload_kg <= 20_000, "Payload must be 0 to 20000 kg."),
            (self.architecture in ("single", "two-stage"), "Architecture: single or two-stage."),
            (20 <= self.lander_dry_kg <= 20_000, "Lander dry mass must be 20 to 20000 kg."),
            (10 <= self.carrier_dry_kg <= 20_000, "Carrier dry mass must be 10 to 20000 kg."),
            (0 <= self.tank_fraction <= 0.5, "Tank fraction must be 0 to 0.5."),
            (150 <= self.isp_s <= 460, "Specific impulse must be 150 to 460 s."),
            (1.3 <= self.thrust_to_weight <= 6, "Lunar thrust-to-weight must be 1.3 to 6."),
            (0 <= self.tcm_m_s <= 300, "Correction allowance must be 0 to 300 m/s."),
            (0 <= self.hover_s <= 300, "Hover allowance must be 0 to 300 s."),
            (0 <= self.margin_percent <= 50, "Δv margin must be 0 to 50 %."),
            (100 <= self.launcher_capacity_kg <= 100_000, "Launcher capacity: 100-100000 kg."),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)
        # The landing site must be overflown: a polar orbit for high latitudes.
        return parse_epoch(self.departure_utc)

    @property
    def lunar_inclination_deg(self):
        """Lowest inclination that passes over the site, at least 10° and at most 90°."""
        return float(np.clip(abs(self.site_latitude_deg) + 2.0, 10.0, 90.0))


def stage_propellant(delta_v_m_s, payload_kg, dry_kg, tank_fraction, isp_s):
    """Propellant (kg) for a stage pushing ``payload_kg`` through ``delta_v_m_s``; None if
    the stage cannot reach that Δv with this tank fraction."""
    ratio = np.exp(delta_v_m_s / 1000 / (isp_s * STANDARD_GRAVITY_KM_S2))
    denominator = 1 - (ratio - 1) * tank_fraction
    if denominator <= 0:
        return None
    return float((ratio - 1) * (payload_kg + dry_kg) / denominator)


def burn(mass_kg, delta_v_m_s, isp_s):
    """Mass after a burn (rocket equation)."""
    return float(mass_kg * np.exp(-delta_v_m_s / 1000 / (isp_s * STANDARD_GRAVITY_KM_S2)))


def _infeasible(stage):
    raise ValidationError(
        f"The {stage} cannot reach its Δv with this tank fraction and Isp. Lower the tank "
        "fraction, raise the Isp or choose two stages."
    )


def _size(design: MissionDesign, legs: dict):
    """Size the stage(s) for the given Δv legs (m/s). Returns masses and the burn sequence."""
    factor = 1 + design.margin_percent / 100
    hover = MOON_GRAVITY_M_S2 * design.hover_s
    lander_legs = ["doi", "descent", "hover"]
    carrier_legs = ["tcm", "loi"]
    if design.architecture == "single":
        lander_legs = carrier_legs + lander_legs
    lander_dv = sum(legs[k] for k in lander_legs if k != "hover") * factor + hover
    lander_prop = stage_propellant(
        lander_dv, design.payload_kg, design.lander_dry_kg, design.tank_fraction, design.isp_s
    )
    if lander_prop is None:
        _infeasible("lander")
    lander_inert = design.lander_dry_kg + design.tank_fraction * lander_prop
    lander_wet = design.payload_kg + lander_inert + lander_prop
    stages = [
        {
            "name": "Lander",
            "legs": lander_legs,
            "dry_kg": design.lander_dry_kg,
            "tank_kg": design.tank_fraction * lander_prop,
            "propellant_kg": lander_prop,
            "wet_kg": lander_wet,
            "delta_v_m_s": lander_dv,
        }
    ]
    total = lander_wet
    if design.architecture == "two-stage":
        carrier_dv = sum(legs[k] for k in carrier_legs) * factor
        carrier_prop = stage_propellant(
            carrier_dv, lander_wet, design.carrier_dry_kg, design.tank_fraction, design.isp_s
        )
        if carrier_prop is None:
            _infeasible("carrier stage")
        carrier_wet = design.carrier_dry_kg + (1 + design.tank_fraction) * carrier_prop
        stages.insert(
            0,
            {
                "name": "Carrier",
                "legs": carrier_legs,
                "dry_kg": design.carrier_dry_kg,
                "tank_kg": design.tank_fraction * carrier_prop,
                "propellant_kg": carrier_prop,
                "wet_kg": carrier_wet,
                "delta_v_m_s": carrier_dv,
            },
        )
        total = carrier_wet + lander_wet
    return stages, total


def _sequence(design, legs, stages, total):
    """Mass before and after each burn, margins spent last (they stay in the tanks)."""
    names = {
        "tcm": "Trajectory corrections",
        "loi": "Lunar orbit insertion",
        "doi": "Descent orbit insertion",
        "descent": "Powered descent",
        "hover": "Hover and site selection",
    }
    rows, mass = [], total
    for stage in stages:
        for leg in stage["legs"]:
            dv = MOON_GRAVITY_M_S2 * design.hover_s if leg == "hover" else legs[leg]
            after = burn(mass, dv, design.isp_s)
            rows.append(
                {
                    "key": leg,
                    "name": names[leg],
                    "stage": stage["name"],
                    "delta_v_m_s": round(dv, 2),
                    "mass_before_kg": round(mass, 2),
                    "mass_after_kg": round(after, 2),
                    "propellant_kg": round(mass - after, 2),
                }
            )
            mass = after
        if stage["name"] == "Carrier":
            # The carrier separates with its dry mass, tanks and unused margin propellant.
            spent = sum(r["propellant_kg"] for r in rows if r["stage"] == "Carrier")
            mass -= stage["wet_kg"] - spent
    return rows, mass


def _landing(design, epoch_arrival, mass_at_doi, inert_kg):
    landing_epoch = epoch_arrival + TimeDelta(design.loiter_days, format="jd")
    landing = LandingDesign(
        landing_utc=landing_epoch.utc.isot[:19] + "Z",
        site_latitude_deg=design.site_latitude_deg,
        site_longitude_deg=design.site_longitude_deg,
        orbit_altitude_km=design.lunar_altitude_km,
        perilune_altitude_km=min(15.0, design.lunar_altitude_km - 5),
        initial_mass_kg=round(mass_at_doi, 3),
        dry_mass_kg=round(inert_kg, 3),
        max_thrust_n=round(design.thrust_to_weight * mass_at_doi * MOON_GRAVITY_M_S2, 1),
        isp_s=design.isp_s,
    )
    return plan_lunar_landing(landing)


def _plan(design: MissionDesign):
    epoch = design.validate()
    transfer = design_lunar_transfer(
        TransferDesign(
            departure_utc=epoch.utc.isot[:19] + "Z",
            parking_altitude_km=design.parking_altitude_km,
            parking_inclination_deg=design.parking_inclination_deg,
            lunar_altitude_km=design.lunar_altitude_km,
            lunar_inclination_deg=design.lunar_inclination_deg,
            direct_days=design.direct_days,
            spacecraft_mass_kg=1000.0,
            isp_s=design.isp_s,
        ),
        "direct",
    )
    legs = {
        "tcm": design.tcm_m_s,
        "loi": float(transfer["loi"]["delta_v_km_s"]) * 1000,
        "doi": 20.0,
        "descent": 1900.0,
    }
    arrival = parse_epoch(transfer["arrival_utc"])
    history = []
    landing = None
    for _ in range(MAX_ITERATIONS):
        stages, total = _size(design, legs)
        rows, _ = _sequence(design, legs, stages, total)
        at_doi = next(r["mass_before_kg"] for r in rows if r["key"] == "doi")
        lander = stages[-1]
        inert = design.payload_kg + lander["dry_kg"] + lander["tank_kg"]
        landing = _landing(design, arrival, at_doi, inert)
        new_doi = landing["doi"]["delta_v_m_s"]
        new_descent = landing["total_delta_v_m_s"] - new_doi
        change = abs(new_descent - legs["descent"]) + abs(new_doi - legs["doi"])
        legs["doi"], legs["descent"] = float(new_doi), float(new_descent)
        history.append(round(legs["doi"] + legs["descent"], 2))
        if change < CONVERGED_M_S:
            break
    stages, total = _size(design, legs)
    rows, landed = _sequence(design, legs, stages, total)
    deterministic = sum(legs.values()) + MOON_GRAVITY_M_S2 * design.hover_s
    margin_dv = (sum(legs.values())) * design.margin_percent / 100

    def total_for(payload=None, margin=None, capacity_check=False):
        changed = MissionDesign(
            **{
                **design.__dict__,
                **({"payload_kg": payload} if payload is not None else {}),
                **({"margin_percent": margin} if margin is not None else {}),
            }
        )
        try:
            return _size(changed, legs)[1]
        except ValidationError:
            return None

    # Wet mass is linear in payload for fixed Δv: find the payload the launcher can carry.
    base, plus = total_for(payload=0.0), total_for(payload=1000.0)
    max_payload = None
    if base is not None and plus is not None and plus > base:
        max_payload = max(0.0, (design.launcher_capacity_kg - base) / ((plus - base) / 1000.0))
    payloads = np.linspace(0, max(2 * design.payload_kg, 1.2 * (max_payload or 0), 200), 41)
    margins = np.linspace(0, 20, 41)
    mass_breakdown = [{"name": "Payload", "kg": round(design.payload_kg, 2)}]
    for stage in stages:
        mass_breakdown.append({"name": f"{stage['name']} dry", "kg": round(stage["dry_kg"], 2)})
        mass_breakdown.append({"name": f"{stage['name']} tanks", "kg": round(stage["tank_kg"], 2)})
    for row in rows:
        mass_breakdown.append({"name": row["name"], "kg": row["propellant_kg"]})
    spent = sum(row["propellant_kg"] for row in rows)
    loaded = sum(stage["propellant_kg"] for stage in stages)
    mass_breakdown.append({"name": "Margin propellant", "kg": round(loaded - spent, 2)})
    return {
        "transfer": {
            "departure_utc": transfer["departure_utc"],
            "arrival_utc": transfer["arrival_utc"],
            "flight_days": float(transfer["flight_days"]),
            "tli_delta_v_m_s": round(float(transfer["tli"]["delta_v_km_s"]) * 1000, 1),
            "c3_km2_s2": transfer["tli"]["c3_km2_s2"],
            "lunar_inclination_deg": design.lunar_inclination_deg,
        },
        "landing": {
            "landing_utc": landing["landing_utc"],
            "sun_elevation_deg": landing["site"]["sun_at_landing_deg"],
            "earth_elevation_deg": landing["site"]["earth_at_landing_deg"],
            "doi_m_s": round(legs["doi"], 2),
            "descent_m_s": round(legs["descent"], 1),
            "braking_s": float(landing["braking"]["duration_s"]),
            "max_thrust_n": round(
                design.thrust_to_weight
                * rows[[r["key"] for r in rows].index("doi")]["mass_before_kg"]
                * MOON_GRAVITY_M_S2,
                1,
            ),
        },
        "phases": rows,
        "stages": [
            {k: (round(v, 2) if isinstance(v, float) else v) for k, v in stage.items()}
            for stage in stages
        ],
        "totals": {
            "delta_v_after_tli_m_s": round(deterministic, 1),
            "margin_m_s": round(margin_dv, 1),
            "mass_at_tli_kg": round(total, 1),
            "landed_mass_kg": round(landed, 1),
            "propellant_kg": round(loaded, 1),
            "payload_fraction": round(design.payload_kg / total, 4),
            "launcher_capacity_kg": design.launcher_capacity_kg,
            "fits": bool(total <= design.launcher_capacity_kg),
            "max_payload_kg": None if max_payload is None else round(max_payload, 1),
        },
        "mass_breakdown": mass_breakdown,
        "sensitivity": {
            "payload_kg": np.round(payloads, 1).tolist(),
            "mass_vs_payload_kg": [
                None if (m := total_for(payload=float(p))) is None else round(m, 1)
                for p in payloads
            ],
            "margin_percent": np.round(margins, 2).tolist(),
            "mass_vs_margin_kg": [
                None if (m := total_for(margin=float(q))) is None else round(m, 1) for q in margins
            ],
        },
        "iterations": history,
    }


@lru_cache(maxsize=16)
def _cached(design: MissionDesign):
    return _plan(design)


def plan_lunar_mission(design: MissionDesign | None = None) -> dict:
    """Δv budget from TLI to touchdown and the stage masses that close it."""
    result = deepcopy(_cached(design or MissionDesign()))
    result["frame"] = (
        "Transfer: Earth-centred ICRS, point-mass Earth, Moon and Sun (TDB). Landing: "
        "Moon-centred inertial descent plane. Δv m/s, masses kg."
    )
    result["notices"] = [
        "TLI is assumed to be performed by the launcher; the mass at TLI is what it must "
        "inject. The launcher capacity is your input, not a vehicle's published performance.",
        "Stage inert mass is a fixed dry mass plus a tank fraction of the propellant; "
        "engines, structure and power are inside the fixed dry mass.",
        "The Δv margin applies to every deterministic burn; the hover allowance is lunar "
        "gravity times the hover time.",
        "The lunar orbit inclination is the site latitude plus 2°, so the orbit passes over "
        "the site; plane-change and phasing costs while waiting in orbit are not included.",
    ]
    return result
