"""Orbit lifetime under atmospheric drag and end-of-life disposal planning.

Model
-----
* Earth-centred two-body orbit with a spherical Earth (radius 6378.137 km) and a static,
  non-rotating atmosphere. Altitude is radius minus the Earth radius. Time is SI seconds
  (reported as Julian years of 365.25 days); distances km; speeds km/s.
* Density: the piecewise exponential table of Vallado (2013), Table 8-4, multiplied by one
  user factor that stands in for solar activity. Real density at 500 km changes by about an
  order of magnitude over a solar cycle.
* Dynamics: Gauss's equations for a and e with the drag acceleration along -v, averaged
  over one orbit by Gauss-Legendre quadrature in eccentric anomaly. The averaged equations
  are integrated until the perigee falls below 120 km, which is counted as re-entry.
* Disposal: a single tangential burn at apogee lowers the perigee until the predicted
  lifetime meets the chosen rule. Propellant follows the rocket equation.
"""

import warnings
from copy import deepcopy
from dataclasses import dataclass
from functools import lru_cache

import erfa
import numpy as np
from astropy.time import TimeDelta
from scipy.integrate import solve_ivp
from scipy.optimize import brentq

from astrodynamics.earth_labs import EARTH_MU, EARTH_RADIUS, parse_epoch
from astrodynamics.exceptions import ValidationError

STANDARD_GRAVITY = 9.80665  # m/s²
YEAR_S = 365.25 * 86400
REENTRY_PERIGEE_KM = 120.0
MAX_YEARS = 200.0
NODES, WEIGHTS = np.polynomial.legendre.leggauss(48)
# Vallado (2013) Table 8-4: base altitude (km), base density (kg/m³), scale height (km).
BASE_ALTITUDE_KM = np.array(
    [0, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 180, 200, 250, 300, 350,
     400, 450, 500, 600, 700, 800, 900, 1000],
    dtype=float,
)  # fmt: skip
BASE_DENSITY = np.array(
    [1.225, 3.899e-2, 1.774e-2, 3.972e-3, 1.057e-3, 3.206e-4, 8.770e-5, 1.905e-5, 3.396e-6,
     5.297e-7, 9.661e-8, 2.438e-8, 8.484e-9, 3.845e-9, 2.070e-9, 5.464e-10, 2.789e-10,
     7.248e-11, 2.418e-11, 9.518e-12, 3.725e-12, 1.585e-12, 6.967e-13, 1.454e-13, 3.614e-14,
     1.170e-14, 5.245e-15, 3.019e-15],
)  # fmt: skip
SCALE_HEIGHT_KM = np.array(
    [7.249, 6.349, 6.682, 7.554, 8.382, 7.714, 6.549, 5.799, 5.382, 5.877, 7.263, 9.473,
     12.636, 16.149, 22.523, 29.740, 37.105, 45.546, 53.628, 53.298, 58.515, 60.828, 63.822,
     71.835, 88.667, 124.64, 181.05, 268.00],
)  # fmt: skip
RULES = {"fcc-5": (5.0, "FCC five-year rule"), "iadc-25": (25.0, "IADC 25-year guideline")}
CURVE_ALTITUDES_KM = np.arange(250.0, 1000.1, 25.0)
ACTIVITY = {"low": 0.3, "mean": 1.0, "high": 3.0}


def density(altitude_km, factor: float = 1.0):
    """Vallado exponential atmosphere, kg/m³, for altitudes in km (clamped at 0 km)."""
    h = np.maximum(np.asarray(altitude_km, dtype=float), 0.0)
    band = np.clip(np.searchsorted(BASE_ALTITUDE_KM, h, side="right") - 1, 0, None)
    return (
        factor * BASE_DENSITY[band] * np.exp(-(h - BASE_ALTITUDE_KM[band]) / SCALE_HEIGHT_KM[band])
    )


@dataclass(frozen=True)
class LifetimeDesign:
    """Orbit, spacecraft drag properties, solar activity and the disposal rule."""

    perigee_altitude_km: float = 550.0
    apogee_altitude_km: float = 550.0
    mass_kg: float = 150.0
    drag_area_m2: float = 1.0
    drag_coefficient: float = 2.2
    density_factor: float = 1.0
    start_utc: str = "2027-01-01T00:00:00Z"
    rule: str = "fcc-5"
    isp_s: float = 220.0

    def validate(self):
        values = [
            self.perigee_altitude_km,
            self.apogee_altitude_km,
            self.mass_kg,
            self.drag_area_m2,
            self.drag_coefficient,
            self.density_factor,
            self.isp_s,
        ]
        if not np.all(np.isfinite(values)):
            raise ValidationError("Lifetime inputs must be finite numbers.")
        checks = (
            (
                150 <= self.perigee_altitude_km <= self.apogee_altitude_km <= 5000,
                "Require 150 km <= perigee <= apogee <= 5000 km.",
            ),
            (0.1 <= self.mass_kg <= 500_000, "Mass must be 0.1 to 500000 kg."),
            (0.001 <= self.drag_area_m2 <= 2000, "Drag area must be 0.001 to 2000 m²."),
            (1 <= self.drag_coefficient <= 4, "Drag coefficient must be 1 to 4."),
            (0.1 <= self.density_factor <= 10, "Density factor must be 0.1 to 10."),
            (self.rule in RULES, "Rule must be fcc-5 or iadc-25."),
            (100 <= self.isp_s <= 500, "Specific impulse must be 100 to 500 s."),
        )
        for passed, message in checks:
            if not passed:
                raise ValidationError(message)
        return parse_epoch(self.start_utc)

    @property
    def ballistic(self):
        """C_D A / m in m²/kg."""
        return self.drag_coefficient * self.drag_area_m2 / self.mass_kg


def averaged_rates(a, e, ballistic, factor):
    """Orbit-averaged da/dt (km/s) and de/dt (1/s) from drag; Gauss-Legendre in E."""
    e = max(e, 0.0)
    big_e = np.pi * (NODES + 1)  # [0, 2π]; symmetric, but full span is cheap and simple
    cos_e = np.cos(big_e)
    r = a * (1 - e * cos_e)
    v2 = EARTH_MU * (2 / r - 1 / a)
    v = np.sqrt(v2)
    per_km = 0.5 * density(r - EARTH_RADIUS, factor) * ballistic * 1000  # 1/km
    tangential = -per_km * v2  # km/s²
    cos_nu = (cos_e - e) / (1 - e * cos_e)
    da = 2 * a**2 * v * tangential / EARTH_MU
    de = 2 * (e + cos_nu) * tangential / v
    weight = WEIGHTS * (1 - e * cos_e) / 2  # dM/(2π) = (1 - e cos E) dE / (2π)
    return float(np.sum(weight * da)), (float(np.sum(weight * de)) if e > 0 else 0.0)


def decay(perigee_km, apogee_km, ballistic, factor, max_years=MAX_YEARS, samples=None):
    """Integrate the averaged equations; return (years or None, history arrays)."""
    a = EARTH_RADIUS + (perigee_km + apogee_km) / 2
    e = (apogee_km - perigee_km) / (2 * a)

    def rhs(_t, y):
        return averaged_rates(y[0], y[1], ballistic, factor)

    def reentry(_t, y):
        return y[0] * (1 - max(y[1], 0.0)) - EARTH_RADIUS - REENTRY_PERIGEE_KM

    reentry.terminal = True
    end = max_years * YEAR_S
    solution = solve_ivp(
        rhs, (0, end), [a, e], method="LSODA", rtol=1e-7, atol=[1e-6, 1e-10], events=reentry,
        dense_output=samples is not None,
    )  # fmt: skip
    years = float(solution.t_events[0][0] / YEAR_S) if solution.t_events[0].size else None
    if samples is None:
        return years, None
    stop = solution.t[-1]
    t = np.linspace(0, stop, samples)
    sma, ecc = solution.sol(t)
    ecc = np.maximum(ecc, 0.0)
    return years, {
        "years": t / YEAR_S,
        "perigee_km": sma * (1 - ecc) - EARTH_RADIUS,
        "apogee_km": sma * (1 + ecc) - EARTH_RADIUS,
    }


def apogee_burn(perigee_km, apogee_km, new_perigee_km):
    """Δv (km/s, positive magnitude) at apogee that moves the perigee to ``new_perigee_km``."""
    ra = EARTH_RADIUS + apogee_km

    def speed(rp):
        return np.sqrt(2 * EARTH_MU * rp / (ra * (ra + rp)))

    return float(speed(EARTH_RADIUS + perigee_km) - speed(EARTH_RADIUS + new_perigee_km))


def _round(values, digits):
    return np.round(np.asarray(values, dtype=float), digits).tolist()


def _years_or_none(value):
    return None if value is None else round(value, 4)


def _plan(design: LifetimeDesign):
    epoch = design.validate()
    beta, factor = design.ballistic, design.density_factor
    years, history = decay(
        design.perigee_altitude_km, design.apogee_altitude_km, beta, factor, samples=301
    )
    limit, rule_name = RULES[design.rule]
    compliant = years is not None and years <= limit
    disposal = direct_deorbit = None
    if not compliant:

        def excess(perigee):
            life, _ = decay(perigee, design.apogee_altitude_km, beta, factor, max_years=limit * 4)
            return (life if life is not None else limit * 4) - limit

        g0 = STANDARD_GRAVITY / 1000

        def propellant(delta_v):
            return design.mass_kg * (1 - np.exp(-delta_v / (design.isp_s * g0)))

        direct = apogee_burn(design.perigee_altitude_km, design.apogee_altitude_km, 50.0)
        direct_deorbit = {
            "delta_v_m_s": round(direct * 1000, 2),
            "propellant_kg": round(float(propellant(direct)), 3),
        }
        low = REENTRY_PERIGEE_KM + 1
        # A heavy, compact object on a long orbit outlasts the rule even from the lowest perigee.
        if low < design.perigee_altitude_km and excess(low) < 0:
            target = brentq(excess, low, design.perigee_altitude_km, xtol=0.05)
            target = max(low, target - 0.05)  # stay on the compliant side of the root
            new_years, new_history = decay(
                target, design.apogee_altitude_km, beta, factor, samples=201
            )
            dv = apogee_burn(design.perigee_altitude_km, design.apogee_altitude_km, target)
            disposal = {
                "target_perigee_km": round(target, 2),
                "delta_v_m_s": round(dv * 1000, 3),
                "propellant_kg": round(float(propellant(dv)), 4),
                "lifetime_years": _years_or_none(new_years),
                "history": {key: _round(value, 4) for key, value in new_history.items()},
            }
    curves = {}
    for name, scale in ACTIVITY.items():  # fixed levels, whatever level the design uses
        lifetimes = [decay(h, h, beta, scale)[0] for h in CURVE_ALTITUDES_KM]
        curves[name] = [_years_or_none(v) for v in lifetimes]
    reentry_utc = None
    if years is not None:
        moment = epoch.tt + TimeDelta(years * YEAR_S, format="sec", scale="tt")
        with warnings.catch_warnings():
            # Future UTC is an estimate anyway: leap seconds are not yet announced.
            warnings.simplefilter("ignore", erfa.ErfaWarning)
            reentry_utc = moment.utc.isot + "Z"
    return {
        "lifetime_years": _years_or_none(years),
        "reentry_utc": reentry_utc,
        "max_years": MAX_YEARS,
        "ballistic_coefficient_kg_m2": round(1 / beta, 3),
        "history": {key: _round(value, 4) for key, value in history.items()},
        "rule": {"name": rule_name, "years": limit, "compliant": compliant},
        "rules": [
            {
                "name": name,
                "years": limit_years,
                "compliant": years is not None and years <= limit_years,
            }
            for limit_years, name in RULES.values()
        ],
        "disposal": disposal,
        "direct_deorbit": direct_deorbit,
        "curve": {
            "altitude_km": CURVE_ALTITUDES_KM.tolist(),
            "factors": dict(ACTIVITY),
            "lifetime_years": curves,
        },
        "density_profile": {
            "altitude_km": list(range(150, 1001, 10)),
            "density_kg_m3": [
                float(f"{v:.4g}") for v in density(np.arange(150, 1001, 10.0), factor)
            ],
        },
    }


@lru_cache(maxsize=32)
def _cached(design: LifetimeDesign):
    return _plan(design)


def plan_orbit_lifetime(design: LifetimeDesign | None = None) -> dict:
    """Predict drag lifetime, check disposal rules and size a perigee-lowering burn."""
    result = deepcopy(_cached(design or LifetimeDesign()))
    result["frame"] = (
        "Earth-centred two-body orbit; spherical Earth, static non-rotating atmosphere. "
        "Altitudes km, years of 365.25 days."
    )
    result["notices"] = [
        "Density uses the Vallado (2013) exponential table times one factor for solar "
        "activity. Real lifetimes depend on the solar cycle and can differ by a factor of "
        "several.",
        "Re-entry is counted when the perigee falls below 120 km.",
        "Atmospheric rotation, lift, attitude changes and other perturbations are ignored.",
        "The FCC rule applies to US-licensed or US-market satellites launched after "
        "29 September 2024; IADC is a voluntary international guideline.",
    ]
    return result
