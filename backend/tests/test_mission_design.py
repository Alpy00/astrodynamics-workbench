"""The two missions must repeat the numbers of the modules they join, and never pass a gap."""

import json
import subprocess
import sys
from dataclasses import asdict, replace

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api.main import app
from astrodynamics import mission_design
from astrodynamics.exceptions import PropagationError, ValidationError
from astrodynamics.lunar_relay import analyze_lunar_relay
from astrodynamics.mission_design import (
    CONTACT_RANGE,
    ISTANBUL,
    WATCH_RANGE,
    ContactGoals,
    ContactMission,
    Requirement,
    WatchGoals,
    WatchMission,
    analyze_contact,
    analyze_watch,
    antenna_gain_dbi,
    best_contact,
    best_watch,
    download_mbit_s,
    judge_mission,
    link_mbit_s,
)
from astrodynamics.spacecraft_budget import transmitter_power_w

WATCH, CONTACT = WatchMission(), ContactMission()


def changed(mission, **values):
    return replace(mission, design=replace(mission.design, **values))


def lines(result):
    return {item["key"]: item for item in result["requirements"]}


def chain(result):
    return {item["key"]: item["value"] for item in result["chain"]}


# The table --------------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("result", "at_least", "state", "margin"),
    [
        (4.0, False, "met", 1.0),
        (5.0, False, "met", 0.0),
        (5.5, False, "broken", -0.5),
        (5.5, True, "met", 0.5),
        (4.0, True, "broken", -1.0),
        (None, False, "unknown", None),
        (float("nan"), True, "unknown", None),
        (float("inf"), True, "unknown", None),
    ],
)
def test_state_and_margin(result, at_least, state, margin):
    line = Requirement("x", "X", 5.0, result, "km", at_least=at_least)
    assert line.state == state
    assert line.margin == pytest.approx(margin) if margin is not None else line.margin is None


def test_a_gap_never_passes():
    good = Requirement("a", "A", 5.0, 1.0, "km")
    gap = Requirement("b", "B", 5.0, None, "km")
    assert judge_mission([good])["works"] is True
    found = judge_mission([good, gap])
    assert (found["works"], found["met"], found["unknown"]) == (False, 1, 1)
    assert judge_mission([])["works"] is False
    never = Requirement("c", "C", 5.0, 1.0, "h", never=True)
    assert never.state == "broken" and never.shortfall == 1


@pytest.mark.parametrize(
    ("result", "at_least", "state"),
    # A result that was still growing: too long is certain, short enough is not.
    [
        (6.0, False, "broken"),
        (5.0, False, "unknown"),
        (1.0, False, "unknown"),
        (6.0, True, "met"),
        (5.0, True, "met"),
        (1.0, True, "unknown"),
    ],
)
def test_an_open_result_is_only_a_lower_bound(result, at_least, state):
    line = Requirement("x", "X", 5.0, result, "h", at_least=at_least, open=True)
    assert line.state == state
    assert 0 <= line.shortfall <= 1
    assert (line.shortfall == 1) == (state == "unknown")
    assert judge_mission([line])["works"] is (state == "met")


# Watch one place --------------------------------------------------------------------------------


def test_the_ready_watch_mission_works():
    result = analyze_watch(WATCH)
    assert result["works"] and result["met"] == 4
    assert all(item["margin"] >= 0 for item in result["requirements"])


def test_watch_repeats_the_numbers_of_its_modules():
    result = analyze_watch(WATCH)
    seen, table, numbers = result["observation"], lines(result), chain(result)
    assert table["longest_wait_days"]["result"] == pytest.approx(
        seen["summary"]["longest_wait_days"], abs=0.006
    )
    assert table["detail_m"]["result"] == pytest.approx(seen["summary"]["detail_worst_m"], abs=6e-4)
    assert table["arrival_hours"]["result"] * 3600 == pytest.approx(
        seen["summary"]["arrival_longest_s"], abs=1
    )
    assert table["mass_kg"]["result"] == result["budget"]["total_kg"]
    assert numbers["home"] == seen["summary"]["pictures"]
    assert numbers["made"] == pytest.approx(seen["memory"]["made_gbit_day"], abs=0.06)
    assert numbers["room"] == pytest.approx(seen["memory"]["room_gbit_day"], abs=0.06)
    # The pixels are as fine as the mirror allows.
    assert seen["camera"]["pixel_m"] == pytest.approx(seen["camera"]["blur_m"], rel=1e-9)


def test_the_radio_uses_exactly_the_given_power():
    design = WATCH.design
    speed = download_mbit_s(design)
    budget = mission_design._watch_budget(design, mission_design._watch_pictures(WATCH))
    link = transmitter_power_w(budget)
    assert link["radio_w"] == design.transmitter_w
    assert link["needed_w"] == pytest.approx(design.transmitter_w, rel=1e-9)
    assert transmitter_power_w(replace(budget, transmitter_w=None))["radio_w"] == link["needed_w"]
    assert link["rate_mbit_s"] == pytest.approx(speed, rel=1e-9)
    # Half the width has a quarter of the area, less a little: a narrow beam loses more to the
    # aiming error of 0.5 deg. Twice the power carries twice the data.
    half = download_mbit_s(replace(design, antenna_m=design.antenna_m / 2))
    assert half == pytest.approx(speed / 4, rel=5e-3) and half > speed / 4
    twice = download_mbit_s(replace(design, transmitter_w=2 * design.transmitter_w))
    assert twice == pytest.approx(2 * speed, rel=1e-9)


def test_a_smaller_antenna_breaks_the_way_home_and_nothing_else():
    good, small = analyze_watch(WATCH), analyze_watch(changed(WATCH, antenna_m=0.1))
    states = {key: item["state"] for key, item in lines(small).items()}
    assert states == {
        "longest_wait_days": "met",
        "detail_m": "met",
        "arrival_hours": "broken",
        "mass_kg": "met",
    }
    numbers = chain(small)
    assert numbers["room"] < numbers["made"] == chain(good)["made"]
    assert "radio can send only" in lines(small)["arrival_hours"]["why"]
    # The last picture is still on board on day 30. It is followed until it arrives.
    assert not lines(small)["arrival_hours"]["open"]
    assert lines(small)["arrival_hours"]["result"] == pytest.approx(37.7, abs=0.1)
    # An even smaller one also loses pictures, so the wait gets too long.
    tiny = lines(analyze_watch(changed(WATCH, antenna_m=0.05)))
    assert tiny["longest_wait_days"]["state"] == "broken"
    assert "do not arrive within the 30 days" in tiny["longest_wait_days"]["why"]


ONLY_WAIT = {"detail_m": None, "arrival_hours": None, "mass_kg": None}


def test_a_wait_without_any_picture_is_never_confirmed():
    """30 days without a picture are not a wait of 30 days."""
    goals = WatchGoals(longest_wait_days=30, **ONLY_WAIT)
    # The satellite looks straight down and never passes the place: 0 of 0.
    none = analyze_watch(replace(changed(WATCH, max_look_deg=1), goals=goals))
    line = lines(none)["longest_wait_days"]
    assert chain(none)["chances"] == chain(none)["home"] == 0
    assert none["observation"]["summary"]["wait_open"]
    assert (line["state"], line["open"], line["result"]) == ("unknown", True, 30)
    assert not none["works"] and "never passes the place" in line["why"]
    # Ten pictures and no station: 0 of 10, and none will ever come.
    unsent = analyze_watch(replace(WATCH, goals=goals, stations=()))
    line = lines(unsent)["longest_wait_days"]
    assert (chain(unsent)["chances"], chain(unsent)["home"]) == (10, 0)
    assert (line["state"], line["never"], unsent["works"]) == ("broken", True, False)
    # A shorter goal is missed for certain.
    strict = analyze_watch(
        replace(changed(WATCH, max_look_deg=1), goals=WatchGoals(longest_wait_days=6, **ONLY_WAIT))
    )
    assert lines(strict)["longest_wait_days"]["state"] == "broken"
    # With pictures the same goal is met, by a wait between two of them.
    good = analyze_watch(replace(WATCH, goals=goals))
    assert good["works"] and not lines(good)["longest_wait_days"]["open"]


def test_pictures_on_board_at_the_end_are_followed():
    """The last two pictures of the 30 days need more than 50 h. They may not be overlooked."""
    slow = changed(WATCH, antenna_m=0.13, memory_gbit=5000)
    result = analyze_watch(replace(slow, goals=WatchGoals(longest_wait_days=7, arrival_hours=40)))
    line = lines(result)["arrival_hours"]
    assert (chain(result)["home"], chain(result)["chances"]) == (8, 10)
    assert (line["state"], line["open"], result["works"]) == ("broken", False, False)
    # The same pictures in longer studies, each with its own new pictures at the end.
    for days in (34, 42, 80):
        study = replace(mission_design._observation(slow), days=days)
        pictures = mission_design.observe(study).pictures(study)
        first = [item for item in pictures if item["time_s"] < 30 * 86400]
        assert len(first) == 10 <= len(pictures)
        assert all(item["state"] == "delivered" for item in first)
        assert max(item["arrives_s"] for item in first) / 3600 == pytest.approx(
            line["result"], abs=1e-3
        )
        # Later pictures wait even longer. They belong to another month.
        if days == 80:
            late = [item["arrives_s"] or 0 for item in pictures[10:]]
            assert max(late) / 3600 > line["result"] + 1
    enough = analyze_watch(replace(slow, goals=WatchGoals(arrival_hours=52)))
    assert lines(enough)["arrival_hours"]["state"] == "met"


def test_a_station_that_never_sees_the_satellite():
    # The orbit stays 7 deg away from the pole, so nothing ever stands 60 deg high there.
    pole = replace(mission_design.SVALBARD, latitude_deg=90, minimum_elevation_deg=60)
    blind = (("Pole", pole),)
    roomy = changed(WATCH, memory_gbit=1e5)  # so that no picture is lost on the way
    table = lines(analyze_watch(replace(roomy, stations=blind)))
    line = table["arrival_hours"]
    assert line["state"] == "broken" and line["open"] and line["result"] > 30 * 24
    assert "still on board on day 60" in line["why"]


def test_one_speed_for_pictures_data_and_mass():
    """Above the fastest download the radio keeps its power, and all parts use the same speed."""
    for watts in (0.5, 120, 250, 500):
        mission = changed(WATCH, transmitter_w=watts)
        seen = mission_design._watch_pictures(mission)
        budget = mission_design._watch_budget(mission.design, seen)
        link = transmitter_power_w(budget)
        speed = download_mbit_s(mission.design)
        assert seen["speed_mbit_s"] == speed == min(1e5, link_mbit_s(mission.design))
        assert link["rate_mbit_s"] == pytest.approx(speed, rel=1e-9)
        assert budget.data_gbit_day == pytest.approx(seen["room_gbit_day"], rel=1e-9)
        assert link["radio_w"] == watts
        result = analyze_watch(mission)
        assert chain(result)["speed"] == pytest.approx(speed, rel=1e-5)
        assert lines(result)["mass_kg"]["state"] in ("met", "broken")
        assert any("The link could carry" in text for text in result["notices"]) == (watts > 100)
    # Six stations near the pole see the satellite for hours. That is still no data limit.
    poles = tuple(
        (f"Pole {lon}", replace(mission_design.SVALBARD, latitude_deg=lat, longitude_deg=lon))
        for lat in (-85, 85)
        for lon in (-120, 0, 120)
    )
    busy = replace(changed(WATCH, transmitter_w=250, altitude_km=1000), stations=poles)
    assert mission_design._watch_pictures(busy)["room_gbit_day"] > 1e6
    assert lines(analyze_watch(busy))["mass_kg"]["result"] is not None


def test_reasons_name_the_right_part():
    queue = lines(analyze_watch(changed(WATCH, antenna_m=0.15)))["arrival_hours"]
    assert queue["state"] == "broken" and "waits behind older ones" in queue["why"]
    strict = replace(WATCH, goals=WatchGoals(1.0, 1.2, 1.0, 100.0))
    table = lines(analyze_watch(strict))
    assert "passes themselves are too rare" in table["longest_wait_days"]["why"]
    assert "Straight down it is 0.98 m" in table["detail_m"]["why"]
    assert "next station comes too late" in table["arrival_hours"]["why"]
    assert "camera" in table["mass_kg"]["why"]


def test_without_a_station_no_picture_counts():
    table = lines(analyze_watch(replace(WATCH, stations=())))
    assert table["longest_wait_days"]["result"] == 30
    assert table["arrival_hours"]["never"] and table["arrival_hours"]["state"] == "broken"
    assert table["detail_m"]["state"] == "unknown"
    assert "no detail to judge" in table["detail_m"]["why"]


def test_a_failed_calculation_leaves_only_its_own_lines_open(monkeypatch):
    def fail(*_):
        raise PropagationError("The orbit could not be followed.")

    analyze_watch.cache_clear()
    monkeypatch.setattr(mission_design, "observe", fail)
    result = analyze_watch(changed(WATCH, years=4.9))
    states = {key: item["state"] for key, item in lines(result).items()}
    assert states.pop("mass_kg") == "met"
    assert set(states.values()) == {"unknown"}
    assert lines(result)["detail_m"]["why"] == "The orbit could not be followed."
    assert not result["works"]

    monkeypatch.undo()
    monkeypatch.setattr(
        mission_design,
        "analyze_budget",
        lambda _: {"converged": False, "total_kg": None, "parts": None},
    )
    result = analyze_watch(changed(WATCH, years=4.8))
    assert lines(result)["mass_kg"]["state"] == "unknown"
    assert result["met"] == 3 and not result["works"]
    analyze_watch.cache_clear()


def test_goals_can_be_left_out():
    only = analyze_watch(replace(WATCH, goals=WatchGoals(None, 1.5, None, None)))
    assert [item["key"] for item in only["requirements"]] == ["detail_m"]
    with pytest.raises(ValidationError, match="at least one"):
        analyze_watch(replace(WATCH, goals=WatchGoals(None, None, None, None)))


def test_the_search_finds_the_lightest_working_design():
    found = best_watch(WATCH)
    assert found["works"] and found["tried"] == np.prod(
        [len({*values, getattr(WATCH.design, key)}) for key, values in WATCH_RANGE.items()]
    )
    best = analyze_watch(changed(WATCH, **found["design"]))
    assert best["requirements"] == found["requirements"]
    mass = lines(best)["mass_kg"]["result"]
    assert mass <= lines(analyze_watch(WATCH))["mass_kg"]["result"]
    # Every step to a lighter neighbour of the range breaks a requirement.
    for name, values in WATCH_RANGE.items():
        lower = [value for value in values if value < found["design"][name]]
        if lower:
            other = analyze_watch(changed(WATCH, **(found["design"] | {name: lower[-1]})))
            assert not other["works"] or lines(other)["mass_kg"]["result"] >= mass


def test_the_search_is_honest_when_nothing_works():
    hard = replace(WATCH, goals=WatchGoals(1.0, 0.5, 1.0, 60.0))
    found = best_watch(hard)
    assert not found["works"] and found["working"] == 0
    assert found["met"] >= found["met_before"]
    cells = found["map"]["cells"]
    assert max(item["met"] for item in cells) == found["met"]


# Contact with the Moon ---------------------------------------------------------------------------


def test_the_ready_contact_mission_works_and_repeats_the_relay_module():
    result = analyze_contact(CONTACT)
    assert result["works"] and result["met"] == 5
    design = CONTACT.relay_design()
    relay = analyze_lunar_relay(design, list(CONTACT.stations))
    full, table = relay["networks"][-1], lines(result)
    assert table["contact_percent"]["result"] == pytest.approx(100 * full["service_fraction"])
    assert table["longest_silence_h"]["result"] == pytest.approx(
        full["longest_gap_s"] / 3600, abs=1e-4
    )
    assert table["broken_silence_h"]["result"] == pytest.approx(
        relay["one_broken"]["longest_gap_s"] / 3600, abs=1e-4
    )
    assert table["data_gbit_day"]["result"] == pytest.approx(
        full["service_fraction"] * 86400 * 3e5 / 1e9, abs=1e-4
    )


def test_a_smaller_dish_on_the_moon_loses_the_far_relays():
    good, small = analyze_contact(CONTACT), analyze_contact(changed(CONTACT, antenna_m=0.2))
    reach = chain(small)["reach"]
    assert reach == pytest.approx(chain(good)["reach"] * 2 / 3, rel=1e-5)
    assert reach < chain(small)["highest"]
    table = lines(small)
    assert table["contact_percent"]["state"] == "broken"
    assert "do not hear the team" in table["contact_percent"]["why"]
    assert table["relays"]["state"] == "met"
    # A four times slower radio reaches twice as far and repairs the contact, not the data.
    slow = analyze_contact(changed(CONTACT, antenna_m=0.2, speed_kbit_s=75))
    assert chain(slow)["reach"] == pytest.approx(2 * reach, rel=1e-5)
    assert lines(slow)["contact_percent"]["state"] == "met"
    assert lines(slow)["data_gbit_day"]["state"] == "broken"


def test_gain_of_a_dish():
    # A dish one wavelength wide: eff pi^2.
    assert antenna_gain_dbi(0.299792458, 1.0) == pytest.approx(10 * np.log10(0.55 * np.pi**2))


def test_one_relay_has_no_reserve():
    table = lines(analyze_contact(changed(CONTACT, relays=1)))
    assert table["broken_silence_h"]["result"] == 28 * 24
    assert "only relay" in table["broken_silence_h"]["why"]


def test_a_relay_that_falls_down_leaves_the_contact_open():
    crash = changed(
        CONTACT,
        perilune_altitude_km=500,
        apolune_altitude_km=15914,
        inclination_deg=90,
        relays=1,
    )
    result = analyze_contact(crash)
    states = {key: item["state"] for key, item in lines(result).items()}
    assert states.pop("relays") == "met"
    assert set(states.values()) == {"unknown"}
    assert "down to the Moon" in lines(result)["contact_percent"]["why"]
    assert not result["works"] and result["relay"] is None

    result = analyze_contact(replace(CONTACT, stations=()))
    assert lines(result)["contact_percent"]["state"] == "unknown"


def test_the_moon_search_saves_a_relay():
    found = best_contact(CONTACT)
    assert found["works"] and found["design"]["relays"] == 2
    assert found["tried"] == np.prod([len(values) for values in CONTACT_RANGE.values()])
    best = analyze_contact(changed(CONTACT, **found["design"]))
    for one, other in zip(best["requirements"], found["requirements"], strict=True):
        assert one["state"] == other["state"]
        assert one["result"] == pytest.approx(other["result"], abs=2e-4)
    alone = replace(CONTACT, goals=ContactGoals(None, None, None, None, 1.0))
    assert best_contact(alone)["design"]["relays"] == 1


# Files and API -----------------------------------------------------------------------------------


def watch_body(**design):
    mission = WATCH
    return {
        "goals": asdict(mission.goals),
        "design": asdict(mission.design) | design,
        "place": {"name": "Istanbul", "latitude_deg": 41.01, "longitude_deg": 28.98},
        "stations": [
            {
                "name": "Svalbard, Norway",
                "latitude_deg": 78.22,
                "longitude_deg": 15.65,
            }
        ],
    }


def contact_body(**design):
    mission = CONTACT
    return {
        "goals": asdict(mission.goals),
        "design": asdict(mission.design) | design,
        "place": {
            "name": "Lunar south pole",
            "latitude_deg": mission.latitude_deg,
            "longitude_deg": mission.longitude_deg,
        },
        "stations": [
            {"name": name, "latitude_deg": item.latitude_deg, "longitude_deg": item.longitude_deg}
            for name, item in mission.stations
        ],
    }


OFFLINE = """
import json, socket, sys
def blocked(*_, **__):
    raise OSError("no network in this test")
socket.socket.connect = blocked
socket.create_connection = blocked
socket.getaddrinfo = blocked
from api.routes.mission_design import ContactRequest, WatchRequest, contact, watch
kind, body = json.load(sys.stdin)
request = {"watch": WatchRequest, "contact": ContactRequest}[kind].model_validate(body)
print(json.dumps({"watch": watch, "contact": contact}[kind](request)["requirements"]))
"""


@pytest.mark.parametrize("kind", ["watch", "contact"])
def test_a_saved_mission_gives_the_same_numbers_without_internet(kind):
    """A fresh program without a network repeats the numbers bit for bit."""
    body = {"watch": watch_body(antenna_m=0.1), "contact": contact_body(antenna_m=0.2)}[kind]
    with TestClient(app) as client:
        response = client.post(f"/api/v1/mission-design/{kind}", json=body)
    assert response.status_code == 200, response.text
    again = subprocess.run(
        [sys.executable, "-c", OFFLINE],
        input=json.dumps([kind, json.loads(json.dumps(body))]),
        capture_output=True,
        text=True,
        check=True,
        timeout=100,
    )
    assert json.loads(again.stdout) == response.json()["requirements"]


def test_api_defaults_errors_and_search():
    with TestClient(app) as client:
        good = client.post("/api/v1/mission-design/watch", json=watch_body()).json()
        assert good["requirements"] == analyze_watch(WATCH)["requirements"]
        good = client.post("/api/v1/mission-design/contact", json=contact_body()).json()
        assert good["requirements"] == analyze_contact(CONTACT)["requirements"]
        best = client.post("/api/v1/mission-design/watch/best", json=watch_body())
        assert best.status_code == 200 and best.json()["works"]

        # An open wait, a late picture and a very strong radio, as the page sends them.
        blind = watch_body(max_look_deg=1) | {"goals": {"longest_wait_days": 30}}
        answer = client.post("/api/v1/mission-design/watch", json=blind).json()
        assert answer["works"] is False and answer["requirements"][0]["state"] == "unknown"
        late = watch_body(antenna_m=0.13, memory_gbit=5000) | {"goals": {"arrival_hours": 40}}
        answer = client.post("/api/v1/mission-design/watch", json=late).json()
        assert answer["works"] is False and answer["requirements"][0]["state"] == "broken"
        strong = watch_body(transmitter_w=250) | {"goals": {"mass_kg": 200}}
        answer = client.post("/api/v1/mission-design/watch", json=strong).json()
        assert answer["requirements"][0]["result"] is not None
        bad = client.post("/api/v1/mission-design/watch", json=watch_body(mirror_m=9))
        assert bad.status_code == 422 and "Mirror" in bad.text
        extra = watch_body() | {"surprise": 1}
        assert client.post("/api/v1/mission-design/watch", json=extra).status_code == 422
        missing = watch_body()
        del missing["design"]["antenna_m"]
        assert client.post("/api/v1/mission-design/watch", json=missing).status_code == 422
        low = watch_body()
        low["stations"][0]["minimum_elevation_deg"] = 5
        answer = client.post("/api/v1/mission-design/watch", json=low)
        assert answer.status_code == 422 and "10 deg" in answer.text


def test_istanbul_as_a_second_station_shortens_the_way():
    more = replace(WATCH, stations=(*WATCH.stations, ("Istanbul", ISTANBUL)))
    first, second = (lines(analyze_watch(item))["arrival_hours"] for item in (WATCH, more))
    assert second["result"] < first["result"] / 10
