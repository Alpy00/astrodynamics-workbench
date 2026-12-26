"""Radio link budget: the equations, a published Voyager 2 budget, passes and data volume."""

from dataclasses import replace
from itertools import pairwise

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
from astrodynamics.horizon import Horizon
from astrodynamics.link_budget import (
    CODINGS,
    RadioLink,
    Surroundings,
    analyze_link,
    half_beam_deg,
    look_at,
    off_axis_loss_db,
    rate_study,
)
from astrodynamics.rain import rain_loss_db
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


def test_flat_land_dry_sky_and_no_channel_change_nothing():
    plain = analyze_link(ORBIT, [ISTANBUL], LINK)
    flat = Surroundings(Horizon((-1.0,) * 360, 40), 0.04, 0)
    same = analyze_link(ORBIT, [ISTANBUL], replace(LINK, bandwidth_mhz=1000), [flat])
    assert plain["effects"] is None and plain["codings"] is None
    for key in ("contact_s", "good_s", "total_bits"):
        assert same[key] == pytest.approx(plain[key], rel=1e-9)
    assert same["hidden_s"] == plain["hidden_s"] == 0
    assert [step["name"] for step in same["effects"]["steps"]] == ["hills", "channel"]
    for step in same["effects"]["steps"]:
        assert step["bits"] == pytest.approx(same["effects"]["ideal_bits"], rel=2e-3)


def test_a_hill_hides_the_satellite_until_it_rises_above_it():
    # A ridge of 25 deg on the western half of the sky.
    ridge = Horizon(tuple(25.0 if 180 <= azimuth < 360 else 0.0 for azimuth in range(360)))
    strong = replace(LINK, transmitter_power_w=50)
    result = analyze_link(ORBIT, [ISTANBUL], strong, [Surroundings(ridge)])
    free = analyze_link(ORBIT, [ISTANBUL], strong)
    assert 0 < result["contact_s"] < free["contact_s"]
    assert result["contact_s"] + result["hidden_s"] == pytest.approx(free["contact_s"])
    assert result["good_s"] == pytest.approx(result["contact_s"], abs=0.5)
    edges = 0
    for item in result["stations"][0]["passes"]:
        for start, end in item["clear_windows"]:
            for time in (start, end):
                if item["start_s"] < time < item["end_s"]:
                    look = look_at(terrestrial_positions(ORBIT, [time]), ISTANBUL[1])
                    assert look.elevation_deg[0] == pytest.approx(
                        ridge.at(look.azimuth_deg)[0], abs=0.05
                    )
                    edges += 1
        for time, clear, elevation, azimuth in zip(
            *(item["samples"][k] for k in ("elapsed_s", "clear", "elevation_deg", "azimuth_deg")),
            strict=True,
        ):
            if abs(elevation - ridge.at(azimuth)) > 0.3:
                assert clear == (elevation > ridge.at(azimuth)), time
    assert edges > 3
    # Behind a wall on all sides there is nothing left, and no advice can help.
    wall = analyze_link(ORBIT, [ISTANBUL], strong, [Surroundings(Horizon((89.0,) * 360))])
    assert wall["contact_s"] == wall["total_bits"] == 0 and wall["needs"] is None
    assert wall["effects"]["steps"][0]["bits"] == 0 < wall["effects"]["ideal_bits"]


def test_pattern_of_the_satellite_antenna():
    # A gain of 6 dBi at 55% efficiency belongs to a beam 82 deg wide.
    assert 2 * half_beam_deg(6) == pytest.approx(81.7, abs=0.1)
    for gain in (6, 20, 40):
        half = half_beam_deg(gain)
        assert off_axis_loss_db(0, gain) == 0
        assert off_axis_loss_db(half, gain) == pytest.approx(3)
        assert off_axis_loss_db(4 * half, gain) == pytest.approx(20)
        loss = off_axis_loss_db(np.linspace(0, 180, 2000), gain)
        assert np.all(np.diff(loss) >= -1e-9)
        # The gain never falls below 0 dBi, except on the first plateau of a small antenna.
        assert loss.max() <= max(20, gain) + 1e-9


def test_angle_between_straight_down_and_the_station():
    times = np.linspace(0, 86400, 500)
    look = look_at(terrestrial_positions(ORBIT, times), ISTANBUL[1])
    seen = look.elevation_deg > 5
    # On a sphere sin(off-nadir) = R cos(elevation) / r. The real Earth differs by a fraction.
    expected = np.degrees(np.arcsin(6378.137 * np.cos(np.radians(look.elevation_deg)) / 6798.137))
    assert look.off_nadir_deg[seen] == pytest.approx(expected[seen], abs=0.8)
    assert seen.sum() > 5


def test_an_antenna_that_looks_down_is_weakest_at_the_horizon():
    down = replace(LINK, antenna_aim="down")
    result = analyze_link(ORBIT, [ISTANBUL], down)
    follows = analyze_link(ORBIT, [ISTANBUL], LINK)
    assert result["total_bits"] < follows["total_bits"]
    item = max(result["stations"][0]["passes"], key=lambda p: p["peak_elevation_deg"])
    low, high = item["budget_low"], item["budget_high"]
    assert low["off_nadir_deg"] > 60 > high["off_nadir_deg"]
    assert low["aiming_loss_db"] > high["aiming_loss_db"]
    error = replace(LINK, aiming_error_deg=half_beam_deg(LINK.satellite_antenna_gain_dbi))
    assert error.margin_db(1000, 40) == pytest.approx(LINK.margin_db(1000, 40) - 3)


def test_rain_takes_signal_and_adds_noise():
    link = replace(LINK, frequency_ghz=26, dish_diameter_m=1.0)
    rain = float(rain_loss_db(10, 26, 30, 41))
    wet, dry = link.budget(800, 30, 0, rain), link.budget(800, 30)
    added = wet["noise_dbw_hz"] - dry["noise_dbw_hz"]
    assert wet["rain_loss_db"] == rain > 5 and 3 < added < 5
    assert wet["margin_db"] == pytest.approx(dry["margin_db"] - rain - added)
    # It rains only in Istanbul, so California brings what it brought before.
    places = [ISTANBUL, CALIFORNIA]
    strong = replace(link, transmitter_power_w=5)
    fine = analyze_link(ORBIT, places, strong)
    storm = analyze_link(ORBIT, places, strong, [Surroundings(rain_mm_h=25), Surroundings()])
    assert storm["stations"][0]["good_s"] < fine["stations"][0]["good_s"]
    assert storm["stations"][1]["good_s"] == fine["stations"][1]["good_s"]
    # Hardly anything happens in S-band.
    slow = analyze_link(ORBIT, [ISTANBUL], LINK, [Surroundings(rain_mm_h=25)])
    assert slow["total_bits"] == pytest.approx(
        analyze_link(ORBIT, [ISTANBUL], LINK)["total_bits"], rel=0.05
    )


def test_codings_of_the_standard():
    assert len(CODINGS) == 28
    # Every coding must stay below the limit of Shannon: bits <= log2(1 + Es/N0).
    for bits, energy in CODINGS.values():
        assert bits < np.log2(1 + 10 ** (energy / 10))
    half = replace(LINK, coding="QPSK 1/2").validate()
    assert half.packing[1] == pytest.approx(1.00 + 0.0486, abs=1e-3)
    assert LINK.packing == (1.0, LINK.required_ebn0_db)


def test_a_narrow_channel_slows_the_radio_down():
    narrow = replace(LINK, bandwidth_mhz=2.5, coding="QPSK 1/2")
    assert narrow.fastest_bps == pytest.approx(2e6 * 0.988858)
    result = analyze_link(ORBIT, [ISTANBUL], narrow)
    assert result["radio"]["asked_bps"] == 5e6
    assert result["radio"]["sent_bps"] == pytest.approx(narrow.fastest_bps)
    assert result["radio"]["channel_mhz"] == pytest.approx(2.5)
    assert result["total_bits"] == pytest.approx(result["good_s"] * narrow.fastest_bps)
    assert result["rates"]["highest_bps"] <= narrow.fastest_bps
    assert max(result["rates"]["curve"]["rate_bps"]) <= narrow.fastest_bps * (1 + 1e-9)
    # Each coding, followed exactly, brings what the table says. Switching beats every single one.
    codings = result["codings"]
    options = {item["name"]: item for item in codings["options"]}
    for name in ("QPSK 1/4", codings["best"]):
        alone = replace(LINK, bandwidth_mhz=2.5, coding=name, data_rate_bps=1e9)
        assert options[name]["bits"] == pytest.approx(
            analyze_link(ORBIT, [ISTANBUL], alone)["total_bits"], rel=0.01
        )
    assert codings["best_bits"] == max(item["bits"] for item in codings["options"])
    assert codings["switching_bits"] > codings["best_bits"]
    # A wide channel for the same data leaves the radio alone.
    wide = analyze_link(ORBIT, [ISTANBUL], replace(narrow, bandwidth_mhz=50))
    assert wide["radio"]["sent_bps"] == 5e6
    assert wide["radio"]["channel_mhz"] < 50


def test_every_step_of_the_real_world_takes_something():
    link = replace(LINK, antenna_aim="down", bandwidth_mhz=3, coding="QPSK 1/2")
    ridge = Surroundings(Horizon((20.0,) * 360), 0.5, 80)
    result = analyze_link(ORBIT, [ISTANBUL], link, [ridge])
    effects = result["effects"]
    assert [step["name"] for step in effects["steps"]] == ["hills", "aim", "rain", "channel"]
    bits = [effects["ideal_bits"], *(step["bits"] for step in effects["steps"])]
    assert all(after <= before * 1.001 for before, after in pairwise(bits))
    assert bits[-1] == result["total_bits"]


@pytest.mark.parametrize(
    "changes",
    [
        {"antenna_aim": "up"},
        {"coding": "QPSK 7/8"},
        {"bandwidth_mhz": 0},
        {"aiming_error_deg": -1},
        {"bits_per_symbol": 0},
    ],
)
def test_impossible_options_are_rejected(changes):
    with pytest.raises(ValidationError):
        replace(LINK, **changes).validate()
    with pytest.raises(ValidationError):
        Surroundings(rain_mm_h=-1).validate()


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


def test_real_conditions_through_the_api():
    body = {
        "perigee_altitude_km": 500,
        "apogee_altitude_km": 500,
        "duration_hours": 24,
        "stations": [
            {"name": "Innsbruck", "latitude_deg": 47.27, "longitude_deg": 11.39, "rain_mm_h": 8}
        ],
        "hills": True,
        "antenna_aim": "down",
        "bandwidth_mhz": 5,
        "coding": "8PSK 2/3",
        "frequency_ghz": 8.2,
    }
    response = client.post("/api/v1/link-budget/analyze", json=body)
    assert response.status_code == 200, response.text
    result = response.json()
    station = result["stations"][0]
    assert len(station["skyline"]["angles_deg"]) == 360
    assert station["skyline"]["highest_deg"] > 15 and station["skyline"]["ground_m"] > 500
    assert station["hidden_s"] > 0 and station["rain_mm_h"] == 8
    assert len(result["effects"]["steps"]) == 4
    assert result["codings"]["best"] in CODINGS
    dry = client.post("/api/v1/link-budget/analyze", json=body | {"hills": False}).json()
    assert dry["stations"][0]["skyline"] is None and dry["hidden_s"] == 0
    for changes in (
        {"antenna_aim": "up"},
        {"coding": "Morse"},
        {"bandwidth_mhz": 0},
        {"frequency_ghz": 80},
        {"stations": [body["stations"][0] | {"rain_mm_h": 300}]},
    ):
        response = client.post("/api/v1/link-budget/analyze", json=body | changes)
        assert response.status_code == 422, changes
        assert response.json()["detail"]
