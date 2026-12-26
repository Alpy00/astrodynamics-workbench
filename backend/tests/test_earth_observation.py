from dataclasses import replace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics.earth_labs import EARTH_RADIUS, EarthOrbit
from astrodynamics.earth_observation import (
    Camera,
    Flight,
    ObservationDesign,
    analyze_observation,
    look,
)
from astrodynamics.exceptions import ValidationError
from astrodynamics.ground_tracks import GroundStation, terrestrial_positions
from astrodynamics.satellite_passes import sun_earth_fixed

SVALBARD = ("Svalbard", GroundStation(78.22, 15.65, 0, 10))
ISTANBUL = ("Istanbul", GroundStation(41.01, 28.98, 0, 10))
DESIGN = ObservationDesign(altitude_km=500, stations=(SVALBARD, ISTANBUL))


def test_twice_the_focal_length_halves_the_pixel():
    camera = Camera()
    longer = replace(camera, focal_length_m=2 * camera.focal_length_m)
    assert longer.pixel_m(500) == pytest.approx(camera.pixel_m(500) / 2)
    assert longer.blur_m(500) == pytest.approx(camera.blur_m(500))
    assert camera.pixel_m(500) == pytest.approx(6.5e-6 * 500e3 / 3.6)


def test_one_metre_from_500_km_needs_a_34_cm_mirror():
    mirror = Camera().mirror_for_m(1.0, 500)
    assert mirror == pytest.approx(0.3355, abs=1e-4)
    assert Camera(aperture_m=mirror).blur_m(500) == pytest.approx(1)


def test_detail_gets_worse_to_the_side():
    camera = Camera()
    assert camera.detail_m(600, 60) == pytest.approx(camera.detail_m(600) / np.sin(np.pi / 3))


def test_path_agrees_with_the_precise_earth_rotation():
    """At any moment the simple path must match the established ground-track code.

    That code gets the slowly turned plane and the place on the lap, and does the rest itself.
    """
    design = ObservationDesign(days=90)
    flight = Flight(design)
    for t in (0.0, 5000.0, 86400.0, 30.4 * 86400, 89 * 86400.0):
        node = np.degrees(flight.node) + 0.98564736 * t / 86400
        orbit = EarthOrbit(
            perigee_altitude_km=design.altitude_km,
            apogee_altitude_km=design.altitude_km,
            inclination_deg=design.inclination_deg,
            raan_deg=float(node % 360),
            argument_of_periapsis_deg=0,
            true_anomaly_deg=float(np.degrees(flight.first + flight.rate * t) % 360),
            duration_hours=1,
            epoch_utc=(flight.epoch + _sec(t))[0].utc.isot + "Z",
        )
        exact = terrestrial_positions(orbit, [0.0])[0]
        assert np.linalg.norm(flight.positions([t])[0] - exact) < 0.5


def test_the_crossing_time_holds_all_season():
    """Mean solar time at the daytime equator crossing, measured with the real Sun."""
    design = ObservationDesign(days=90)
    flight = Flight(design)
    for lap in (0, 700, 1360):
        t = (np.pi + 2 * np.pi * lap) / design.lap_rate
        position = flight.positions([t])[0]
        assert abs(position[2]) < 1e-3 * EARTH_RADIUS
        sun = sun_earth_fixed(flight.epoch + _sec(t))[0]
        hour = (
            12
            + np.degrees(
                np.arctan2(
                    sun[0] * position[1] - sun[1] * position[0],
                    sun[0] * position[0] + sun[1] * position[1],
                )
            )
            / 15
        )
        # The real Sun runs up to 17 minutes ahead of or behind the mean one.
        assert hour == pytest.approx(10.5, abs=0.3)


def _sec(value):
    from astropy.time import TimeDelta

    return TimeDelta([value], format="sec")


def test_pictures_are_taken_within_reach_and_in_daylight():
    result = analyze_observation(DESIGN)
    taken = [item for item in result["chances"] if item["state"] != "night"]
    assert taken
    for item in taken:
        assert item["look_deg"] <= DESIGN.max_look_deg + 1e-6
        assert item["sun_deg"] >= DESIGN.lowest_sun_deg
        assert 9 < item["solar_hour"] < 13
    assert result["summary"]["pictures"] == len(taken)
    # Nothing is closer to straight down than the chosen moment.
    flight = Flight(DESIGN)
    around = flight.positions(taken[0]["time_s"] + np.linspace(-40, 40, 81))
    assert look(around, DESIGN.place)[0].min() == pytest.approx(taken[0]["look_deg"], abs=0.02)


def test_the_data_books_close():
    for stations in ((SVALBARD, ISTANBUL), (ISTANBUL,), ()):
        memory = analyze_observation(replace(DESIGN, stations=stations))["memory"]
        parts = memory["delivered_gbit"] + memory["stored_gbit"] + memory["lost_gbit"]
        assert parts == pytest.approx(memory["made_gbit"], abs=0.01)
        assert max(memory["level_gbit"]) <= DESIGN.memory_gbit


def test_a_full_memory_loses_pictures():
    helped = analyze_observation(DESIGN)
    alone = analyze_observation(replace(DESIGN, stations=()))
    assert helped["summary"]["lost_pictures"] == 0
    assert alone["summary"]["lost_pictures"] == helped["summary"]["pictures"]
    assert alone["summary"]["pictures"] == 0
    assert alone["summary"]["longest_wait_days"] == DESIGN.days


def test_a_wider_look_never_gives_fewer_days():
    looks = analyze_observation(DESIGN)["looks"]
    assert np.all(np.diff(looks["days_with_picture"]) >= 0)
    assert np.all(np.diff(looks["longest_wait_days"]) <= 1e-9)
    index = looks["look_deg"].index(30.0)
    summary = analyze_observation(DESIGN)["summary"]
    assert looks["days_with_picture"][index] == summary["days_with_picture"]
    assert looks["longest_wait_days"][index] == summary["longest_wait_days"]


def test_fifteen_laps_a_day_repeat_the_same_tracks():
    """At 560 km the satellite flies 15 laps a day and misses the same places for weeks."""
    result = analyze_observation(replace(DESIGN, altitude_km=560))
    assert result["orbit"]["laps_per_day"] == pytest.approx(15, abs=0.02)
    assert result["summary"]["days_with_picture"] == 0
    assert result["summary"]["detail_best_m"] is None


def test_the_height_study_agrees_with_the_full_study():
    result = analyze_observation(DESIGN)
    index = result["heights"]["height_km"].index(500)
    assert result["heights"]["days_with_picture"][index] == result["summary"]["days_with_picture"]


@pytest.mark.parametrize(
    "change",
    [
        {"days": 0},
        {"altitude_km": 100},
        {"altitude_km": float("nan")},
        {"max_look_deg": 80},
        {"camera": Camera(aperture_m=0)},
        {"memory_gbit": 0},
        {"stations": (ISTANBUL,) * 7},
        {"place": GroundStation(95, 0)},
    ],
)
def test_impossible_designs_are_refused(change):
    with pytest.raises(ValidationError):
        analyze_observation(replace(DESIGN, **change))


def test_api_round_trip():
    client = TestClient(app)
    response = client.post(
        "/api/v1/earth-observation/analyze",
        json={
            "days": 10,
            "place": {"name": "Istanbul", "latitude_deg": 41.01, "longitude_deg": 28.98},
            "stations": [{"name": "Istanbul", "latitude_deg": 41.01, "longitude_deg": 28.98}],
        },
    )
    assert response.status_code == 200
    body = response.json()
    assert body["summary"]["chances"] == len(body["chances"])
    assert len(body["memory"]["time_s"]) == len(body["memory"]["level_gbit"])
    assert client.post("/api/v1/earth-observation/analyze", json={"days": 500}).status_code == 422
