"""SGP4 for near-Earth satellites, vectorized over time.

Public orbit data (general perturbations "mean elements") only fit the model that produced
them. That model is SGP4, so this module implements its near-Earth branch as published by
Vallado, Crawford, Hujsak and Kelso, "Revisiting Spacetrack Report #3" (AIAA 2006-6753),
with the WGS-72 constants it was fitted with. Periods of 225 minutes and longer need the
deep-space branch, which is not included.

Input: mean elements in degrees and revolutions per day, drag term B* in 1/Earth radii.
Output: position (km) and velocity (km/s) in TEME axes (true equator, mean equinox of date).
"""

from dataclasses import dataclass

import numpy as np

from astrodynamics.exceptions import PropagationError, ValidationError

RADIUS_KM = 6378.135
MU_KM3_S2 = 398600.8
XKE = 60.0 / np.sqrt(RADIUS_KM**3 / MU_KM3_S2)
J2, J3, J4 = 0.001082616, -0.00000253881, -0.00000165597
J3_J2 = J3 / J2
TURN = 2 * np.pi
DEEP_SPACE_MINUTES = 225.0


@dataclass(frozen=True)
class MeanElements:
    """One general-perturbations element set. ``epoch_utc`` is ISO 8601 with a timezone."""

    epoch_utc: str
    mean_motion_rev_day: float
    eccentricity: float
    inclination_deg: float
    raan_deg: float
    argument_of_perigee_deg: float
    mean_anomaly_deg: float
    bstar: float = 0.0

    def validate(self):
        values = [
            self.mean_motion_rev_day,
            self.eccentricity,
            self.inclination_deg,
            self.raan_deg,
            self.argument_of_perigee_deg,
            self.mean_anomaly_deg,
            self.bstar,
        ]
        if not np.all(np.isfinite(values)):
            raise ValidationError("Orbit data must be finite numbers.")
        if not 1440 / DEEP_SPACE_MINUTES < self.mean_motion_rev_day <= 17.5:
            raise ValidationError("Only orbits with periods from 83 to 225 minutes are supported.")
        if not 0 <= self.eccentricity < 0.7 or not 0 <= self.inclination_deg <= 180:
            raise ValidationError("Orbit data are outside the range of the near-Earth model.")
        if abs(self.bstar) > 0.1:
            raise ValidationError("The drag term B* is outside its usual range.")
        return self


def propagate(elements: MeanElements, minutes):
    """Position (n, 3) km and velocity (n, 3) km/s, TEME, at ``minutes`` after the epoch."""
    elements.validate()
    t = np.atleast_1d(np.asarray(minutes, dtype=float))
    ecco, bstar = elements.eccentricity, elements.bstar
    inclo, nodeo, argpo, mo = np.radians(
        [
            elements.inclination_deg,
            elements.raan_deg,
            elements.argument_of_perigee_deg,
            elements.mean_anomaly_deg,
        ]
    )
    no_kozai = elements.mean_motion_rev_day * TURN / 1440

    # Recover the un-Kozai'd mean motion and semi-major axis.
    omeosq = 1 - ecco**2
    rteosq = np.sqrt(omeosq)
    cosio, sinio = np.cos(inclo), np.sin(inclo)
    cosio2, cosio4 = cosio**2, cosio**4
    ak = (XKE / no_kozai) ** (2 / 3)
    d1 = 0.75 * J2 * (3 * cosio2 - 1) / (rteosq * omeosq)
    delta = d1 / ak**2
    adel = ak * (1 - delta**2 - delta * (1 / 3 + 134 * delta**2 / 81))
    no = no_kozai / (1 + d1 / adel**2)
    ao = (XKE / no) ** (2 / 3)
    po = ao * omeosq
    con42 = 1 - 5 * cosio2
    con41 = -con42 - 2 * cosio2
    rp = ao * (1 - ecco)
    if rp < 1:
        raise PropagationError("The perigee of these orbit data lies below the ground.")
    simple = rp < 220 / RADIUS_KM + 1

    # Atmospheric fitting height, lowered for very low perigees.
    sfour, qzms24 = 78 / RADIUS_KM + 1, ((120 - 78) / RADIUS_KM) ** 4
    perigee = (rp - 1) * RADIUS_KM
    if perigee < 156:
        height = 20.0 if perigee < 98 else perigee - 78
        sfour, qzms24 = height / RADIUS_KM + 1, ((120 - height) / RADIUS_KM) ** 4
    tsi = 1 / (ao - sfour)
    eta = ao * ecco * tsi
    etasq, eeta = eta**2, ecco * eta
    psisq = abs(1 - etasq)
    coef = qzms24 * tsi**4
    coef1 = coef / psisq**3.5
    x1mth2 = 1 - cosio2
    cc2 = (
        coef1
        * no
        * (
            ao * (1 + 1.5 * etasq + eeta * (4 + etasq))
            + 0.375 * J2 * tsi / psisq * con41 * (8 + 3 * etasq * (8 + etasq))
        )
    )
    cc1 = bstar * cc2
    round_orbit = ecco <= 1e-4
    cc3 = 0.0 if round_orbit else -2 * coef * tsi * J3_J2 * no * sinio / ecco
    cc4 = (
        2
        * no
        * coef1
        * ao
        * omeosq
        * (
            eta * (2 + 0.5 * etasq)
            + ecco * (0.5 + 2 * etasq)
            - J2
            * tsi
            / (ao * psisq)
            * (
                -3 * con41 * (1 - 2 * eeta + etasq * (1.5 - 0.5 * eeta))
                + 0.75 * x1mth2 * (2 * etasq - eeta * (1 + etasq)) * np.cos(2 * argpo)
            )
        )
    )
    cc5 = 2 * coef1 * ao * omeosq * (1 + 2.75 * (etasq + eeta) + eeta * etasq)

    # Secular rates from J2, J2 squared and J4.
    temp1 = 1.5 * J2 / po**2 * no
    temp2 = 0.5 * temp1 * J2 / po**2
    temp3 = -0.46875 * J4 / po**4 * no
    mdot = (
        no
        + 0.5 * temp1 * rteosq * con41
        + 0.0625 * temp2 * rteosq * (13 - 78 * cosio2 + 137 * cosio4)
    )
    argpdot = (
        -0.5 * temp1 * con42
        + 0.0625 * temp2 * (7 - 114 * cosio2 + 395 * cosio4)
        + temp3 * (3 - 36 * cosio2 + 49 * cosio4)
    )
    xhdot1 = -temp1 * cosio
    nodedot = xhdot1 + (0.5 * temp2 * (4 - 19 * cosio2) + 2 * temp3 * (3 - 7 * cosio2)) * cosio
    nodecf = 3.5 * omeosq * xhdot1 * cc1
    t2cof = 1.5 * cc1
    xlcof = -0.25 * J3_J2 * sinio * (3 + 5 * cosio) / max(1 + cosio, 1.5e-12)
    aycof = -0.5 * J3_J2 * sinio

    # Drag and gravity, applied to the mean elements.
    xmdf, argpdf = mo + mdot * t, argpo + argpdot * t
    nodem = nodeo + nodedot * t + nodecf * t**2
    argpm, mm = argpdf, xmdf
    tempa, tempe, templ = 1 - cc1 * t, bstar * cc4 * t, t2cof * t**2
    if not simple:
        omgcof = bstar * cc3 * np.cos(argpo)
        xmcof = 0.0 if round_orbit else -2 / 3 * coef * bstar / eeta
        delmo = (1 + eta * np.cos(mo)) ** 3
        cc1sq = cc1**2
        d2 = 4 * ao * tsi * cc1sq
        temp = d2 * tsi * cc1 / 3
        d3 = (17 * ao + sfour) * temp
        d4 = 0.5 * temp * ao * tsi * (221 * ao + 31 * sfour) * cc1
        t3cof = d2 + 2 * cc1sq
        t4cof = 0.25 * (3 * d3 + cc1 * (12 * d2 + 10 * cc1sq))
        t5cof = 0.2 * (3 * d4 + 12 * cc1 * d3 + 6 * d2**2 + 15 * cc1sq * (2 * d2 + cc1sq))
        shift = omgcof * t + xmcof * ((1 + eta * np.cos(xmdf)) ** 3 - delmo)
        mm, argpm = xmdf + shift, argpdf - shift
        tempa = tempa - d2 * t**2 - d3 * t**3 - d4 * t**4
        tempe = tempe + bstar * cc5 * (np.sin(mm) - np.sin(mo))
        templ = templ + t3cof * t**3 + t**4 * (t4cof + t * t5cof)
    am = (XKE / no) ** (2 / 3) * tempa**2
    nm = XKE / am**1.5
    em = ecco - tempe
    if np.any(tempa <= 0) or np.any(em >= 1) or np.any(em < -0.001) or np.any(am < 0.95):
        raise PropagationError("The satellite has re-entered before the end of this period.")
    em = np.maximum(em, 1e-6)
    mm = mm + no * templ

    # Long-period terms from J3.
    axnl = em * np.cos(argpm)
    temp = 1 / (am * (1 - em**2))
    aynl = em * np.sin(argpm) + temp * aycof
    u = np.mod(mm + argpm + temp * xlcof * axnl, TURN)

    # Kepler's equation in equinoctial form.
    eo1 = u.copy()
    for _ in range(12):
        s, c = np.sin(eo1), np.cos(eo1)
        step = (u - aynl * c + axnl * s - eo1) / (1 - c * axnl - s * aynl)
        eo1 = eo1 + np.clip(step, -0.95, 0.95)
        if np.max(np.abs(step)) < 1e-12:
            break
    s, c = np.sin(eo1), np.cos(eo1)

    # Short-period terms from J2.
    ecose, esine = axnl * c + aynl * s, axnl * s - aynl * c
    el2 = axnl**2 + aynl**2
    pl = am * (1 - el2)
    rl = am * (1 - ecose)
    rdotl = np.sqrt(am) * esine / rl
    rvdotl = np.sqrt(pl) / rl
    betal = np.sqrt(1 - el2)
    temp = esine / (1 + betal)
    sinu = am / rl * (s - aynl - axnl * temp)
    cosu = am / rl * (c - axnl + aynl * temp)
    su = np.arctan2(sinu, cosu)
    sin2u, cos2u = 2 * sinu * cosu, 1 - 2 * sinu**2
    temp1 = 0.5 * J2 / pl
    temp2 = temp1 / pl
    mrt = rl * (1 - 1.5 * temp2 * betal * con41) + 0.5 * temp1 * x1mth2 * cos2u
    su = su - 0.25 * temp2 * (7 * cosio2 - 1) * sin2u
    node = nodem + 1.5 * temp2 * cosio * sin2u
    inc = inclo + 1.5 * temp2 * cosio * sinio * cos2u
    mvt = rdotl - nm * temp1 * x1mth2 * sin2u / XKE
    rvdot = rvdotl + nm * temp1 * (x1mth2 * cos2u + 1.5 * con41) / XKE

    sin_su, cos_su = np.sin(su), np.cos(su)
    sin_node, cos_node = np.sin(node), np.cos(node)
    sin_i, cos_i = np.sin(inc), np.cos(inc)
    xmx, xmy = -sin_node * cos_i, cos_node * cos_i
    radial = np.column_stack(
        (xmx * sin_su + cos_node * cos_su, xmy * sin_su + sin_node * cos_su, sin_i * sin_su)
    )
    along = np.column_stack(
        (xmx * cos_su - cos_node * sin_su, xmy * cos_su - sin_node * sin_su, sin_i * cos_su)
    )
    speed = RADIUS_KM * XKE / 60
    return (
        mrt[:, None] * radial * RADIUS_KM,
        (mvt[:, None] * radial + rvdot[:, None] * along) * speed,
    )
