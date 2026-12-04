import numpy as np

from astrodynamics.metrics import c3_km2_s2, hyperbolic_excess_speed_km_s


def test_departure_v_infinity_and_c3_use_one_canonical_formula() -> None:
    transfer_velocity = np.array([32.0, 3.0, 0.0])
    earth_velocity = np.array([29.0, 3.0, 0.0])
    v_inf = hyperbolic_excess_speed_km_s(transfer_velocity, earth_velocity)

    assert v_inf == 3.0
    assert c3_km2_s2(v_inf) == 9.0


def test_arrival_v_infinity_is_endpoint_velocity_difference() -> None:
    transfer_arrival = np.array([20.0, -8.0, 1.0])
    mars_velocity = np.array([23.0, -4.0, 1.0])

    assert hyperbolic_excess_speed_km_s(transfer_arrival, mars_velocity) == 5.0
