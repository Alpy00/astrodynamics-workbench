"""Radio link budget: the equations, a published Voyager 2 budget, passes and data volume."""

from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.earth_labs import EarthOrbit
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_network import analyze_ground_network
from astrodynamics.ground_tracks import (
    GroundStation,
    station_observables,
    terrestrial_positions,
)
from astrodynamics.link_budget import RadioLink, analyze_link, rate_study
from astrodynamics.windows import windows_above

client = TestClient(app)
LINK = RadioLink()
ORBIT = EarthOrbit(perigee_altitude_km=420, apogee_altitude_km=420, duration_hours=24)
ISTANBUL = ("Istanbul", GroundStation(41.01, 28.98))
CALIFORNIA = ("California", GroundStation(34.05, -118.24))


def test_voyager_2_downlink_matches_the_published_table():
    # JPL DESCANSO article 4, table 5-3: Voyager 2 to the 70 m dish in Canberra, 1996-01-01.
    gain, noise_k, wavelength = 74.01, 21.12, 299792.458 / 8.415 / 1e6
    link = RadioLink(
        frequency_ghz=8.415,
        transmitter_power_w=10 ** (40.90 / 10) / 1000,
        satellite_antenna_gain_dbi=48.20,
        dish_diameter_m=70,
        dish_efficiency=10 ** (gain / 10) / (np.pi * 70 / wavelength) ** 2,
        system_noise_k=noise_k,
        zenith_loss_db=0.04 * np.sin(np.radians(58.01)),
        other_losses_db=0.10 + 0.08 + 0.20,
        data_rate_bps=160,
    ).validate()
    # A 70 m dish reaches this gain at a believable efficiency.
    assert 0.6 < link.dish_efficiency < 0.75
    lines = link.budget(7.273e9, 58.01)
    assert lines["spreading_loss_db"] == pytest.approx(308.19, abs=0.02)
    assert lines["dish_gain_db"] == pytest.approx(gain, abs=1e-6)
    assert lines["noise_dbw_hz"] + 30 == pytest.approx(-185.35, abs=0.01)
    assert lines["received_dbw"] + 30 == pytest.approx(-145.5, abs=0.1)
    assert lines["signal_to_noise_density_dbhz"] == pytest.approx(39.9, abs=0.1)
    assert lines["data_rate_db"] == pytest.approx(22.04, abs=0.01)


def test_textbook_scaling_of_the_budget():
    # Free-space loss at 1 km and 1 GHz is 92.45 dB.
    one = replace(LINK, frequency_ghz=1.0)
    assert one.spreading_loss_db(1.0) == pytest.approx(92.45, abs=0.005)
    margin = LINK.margin_db(1000, 40)
    assert LINK.margin_db(2000, 40) - margin == pytest.approx(-6.0206, abs=1e-4)
    double = replace(LINK, transmitter_power_w=2 * LINK.transmitter_power_w)
    assert double.margin_db(1000, 40) - margin == pytest.approx(3.0103, abs=1e-4)
    wide = replace(LINK, dish_diameter_m=2 * LINK.dish_diameter_m)
    assert wide.margin_db(1000, 40) - margin == pytest.approx(6.0206, abs=1e-4)
    assert wide.beam_width_deg == pytest.approx(LINK.beam_width_deg / 2)
    fast = replace(LINK, data_rate_bps=10 * LINK.data_rate_bps)
    assert fast.margin_db(1000, 40) - margin == pytest.approx(-10)
    # With a fixed gain in space and a fixed dish on the ground the frequency cancels out.
    high = replace(LINK, frequency_ghz=8.2)
    assert high.margin_db(1000, 40) == pytest.approx(margin)
    assert LINK.air_loss_db(30) == pytest.approx(2 * LINK.air_loss_db(90))


def test_lines_of_the_budget_add_up():
    lines = LINK.budget(1500, 10)
    received = (
        lines["transmitter_dbw"]
        + lines["satellite_antenna_db"]
        - lines["spreading_loss_db"]
        - lines["air_loss_db"]
        - lines["other_losses_db"]
        + lines["dish_gain_db"]
    )
    assert lines["received_dbw"] == pytest.approx(received)
    left = received - lines["noise_dbw_hz"] - lines["data_rate_db"] - lines["required_ebn0_db"]
    assert lines["margin_db"] == pytest.approx(left)
    # The rate limit is the rate that leaves exactly the wanted margin.
    limit = replace(LINK, data_rate_bps=float(10 ** (LINK.rate_limit_db(1500, 10) / 10)))
    assert limit.margin_db(1500, 10) == pytest.approx(LINK.required_margin_db)


def test_windows_above_a_level():
    def hill(times):
        return 100 - (np.asarray(times) - 47.3) ** 2

    times = np.arange(0.0, 101.0, 10)
    assert windows_above(hill, times, 75) == [pytest.approx((42.3, 52.3), abs=0.01)]
    # The top lies between two samples that are both below the level.
    assert windows_above(hill, times, 99) == [pytest.approx((46.3, 48.3), abs=0.01)]
    assert windows_above(hill, times, 101) == []
    assert windows_above(hill, times, -1e5) == [(0, 100)]
    waves = windows_above(np.sin, np.linspace(0, 4 * np.pi, 41), 0.5)
    assert len(waves) == 2
    assert waves[0] == pytest.approx((np.pi / 6, 5 * np.pi / 6), abs=0.01)


def test_seconds_of_each_rate_by_hand():
    # The limit climbs from 0 to 20 dB in 100 s and stays there for 50 s. A second contact is flat.
    times = np.array([0, 100, 150, np.nan, 500, 520])
    limits = np.array([0, 20, 20, np.nan, 10, 10.0])
    rates = [1, 10, 100, 101]
    assert rate_study(times, limits, rates) == pytest.approx([170, 120, 50, 0])
    # 1 Mbit/s without a break for 100 s carries 100 Mbit.
    flat = rate_study(np.array([0.0, 100.0]), np.array([60.0, 60.0]), [1e6])
    assert flat[0] * 1e6 == pytest.approx(100e6)


def test_data_counts_only_while_the_margin_is_there():
    result = analyze_link(ORBIT, [ISTANBUL], LINK)
    station = ISTANBUL[1]
    passes = result["stations"][0]["passes"]
    assert 0 < result["good_s"] < result["contact_s"]
    assert result["total_bits"] == pytest.approx(result["good_s"] * LINK.data_rate_bps)
    partly = [p for p in passes if p["good_windows"]]
    assert partly and len(partly) < len(passes)
    for item in partly:
        for start, end in item["good_windows"]:
            assert item["start_s"] <= start < end <= item["end_s"]
            for edge in (start, end):
                elevation, _, ranges = station_observables(
                    terrestrial_positions(ORBIT, [edge]), station
                )
                assert LINK.margin_db(ranges, elevation)[0] == pytest.approx(3, abs=0.01)
        assert item["samples"]["bits"][-1] == pytest.approx(item["bits"], abs=1)
        assert item["budget_high"]["margin_db"] > item["budget_low"]["margin_db"]


def test_strong_link_uses_every_second_that_the_network_sees():
    strong = replace(LINK, transmitter_power_w=50)
    stations = [ISTANBUL, CALIFORNIA]
    result = analyze_link(ORBIT, stations, strong)
    network = analyze_ground_network(ORBIT, stations)["networks"][-1]
    assert result["contact_s"] == pytest.approx(network["total_access_s"])
    assert result["good_s"] == pytest.approx(result["contact_s"], abs=0.5)
    weak = analyze_link(ORBIT, stations, replace(LINK, data_rate_bps=1e9))
    assert weak["good_s"] == 0 and weak["total_bits"] == 0


def test_two_stations_at_one_place_download_the_same_bits_once():
    one = analyze_link(ORBIT, [ISTANBUL], LINK)
    two = analyze_link(ORBIT, [ISTANBUL, ("Twin", ISTANBUL[1])], LINK)
    assert two["total_bits"] == pytest.approx(one["total_bits"])
    assert two["stations"][0]["added_bits"] == pytest.approx(0)
    more = analyze_link(ORBIT, [ISTANBUL, CALIFORNIA], LINK)
    assert more["total_bits"] > one["total_bits"]
    added = more["stations"][1]["added_bits"]
    assert more["total_bits"] == pytest.approx(one["total_bits"] + added)


def test_advice_is_right_when_it_is_followed():
    result = analyze_link(ORBIT, [ISTANBUL], LINK)
    needs, rates = result["needs"], result["rates"]
    assert needs["missing_db"] > 0
    for change in ("dish_diameter_m", "transmitter_power_w"):
        better = analyze_link(ORBIT, [ISTANBUL], replace(LINK, **{change: needs[change]}))
        assert better["good_s"] == pytest.approx(better["contact_s"], rel=0.002)
    best = analyze_link(ORBIT, [ISTANBUL], replace(LINK, data_rate_bps=rates["best_bps"]))
    assert best["total_bits"] == pytest.approx(rates["best_bits"], rel=0.003)
    for factor in (0.7, 0.95, 1.05, 1.5):
        other = replace(LINK, data_rate_bps=factor * rates["best_bps"])
        assert analyze_link(ORBIT, [ISTANBUL], other)["total_bits"] <= 1.001 * rates["best_bits"]
    assert rates["always_bps"] <= rates["best_bps"] <= rates["highest_bps"]
    assert rates["following_bits"] > rates["best_bits"]
    assert max(rates["curve"]["bits"]) == pytest.approx(rates["best_bits"], rel=0.02)


def test_no_contact_gives_no_data_and_no_advice():
    result = analyze_link(replace(ORBIT, inclination_deg=0), [ISTANBUL], LINK)
    assert result["contact_s"] == result["total_bits"] == 0
    assert result["rates"] is None and result["needs"] is None


def test_signal_from_the_moon_is_far_weaker():
    near, _, moon, mars = analyze_link(ORBIT, [ISTANBUL], LINK)["far_places"]
    # (384400 / 420)^2 in power, and the same factor in data rate.
    assert near["rate_bps"] / moon["rate_bps"] == pytest.approx((384400 / 420) ** 2)
    assert moon["light_time_s"] == pytest.approx(1.282, abs=0.001)
    assert mars["rate_bps"] < moon["rate_bps"]


@pytest.mark.parametrize(
    "changes",
    [
        {"dish_diameter_m": 0.1},
        {"transmitter_power_w": 0},
        {"dish_efficiency": 1.2},
        {"data_rate_bps": float("nan")},
        {"zenith_loss_db": -1},
    ],
)
def test_impossible_radios_are_rejected(changes):
    with pytest.raises(ValidationError):
        replace(LINK, **changes).validate()


def test_link_budget_api_contract():
    body = {
        "perigee_altitude_km": 420,
        "apogee_altitude_km": 420,
        "duration_hours": 24,
        "stations": [{"name": "Istanbul", "latitude_deg": 41.01, "longitude_deg": 28.98}],
    }
    response = client.post("/api/v1/link-budget/analyze", json=body)
    assert response.status_code == 200, response.text
    result = response.json()
    assert result["frame"] and result["notices"] and result["epoch_utc"].endswith("Z")
    samples = result["stations"][0]["passes"][0]["samples"]
    assert {len(values) for values in samples.values()} == {61}
    assert len(result["rates"]["curve"]["rate_bps"]) == len(result["rates"]["curve"]["bits"])
    low = [body["stations"][0] | {"minimum_elevation_deg": 2}]
    for changes in (
        {"dish_diameter_m": 0.1},
        {"transmitter_power_w": 0},
        {"stations": []},
        {"stations": low},
        {"duration_hours": 100},
        {"colour": 1},
    ):
        response = client.post("/api/v1/link-budget/analyze", json=body | changes)
        assert response.status_code == 422, changes
        assert response.json()["detail"]
