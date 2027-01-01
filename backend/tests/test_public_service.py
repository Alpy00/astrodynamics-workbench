"""Limits, queue and remembered answers of the web version."""

import asyncio
import json
import time

import httpx
import pytest
from astropy.utils.data import conf
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.config import Settings
from api.main import create_app
from api.public_service import Allowances, Answers, Limits, PublicService, SharedClock, visitor_of

SITE = "https://site.example"
STATE = {
    "gravitational_parameter_km3_s2": 398600.4418,
    "position_km": [7000, 0, 0],
    "velocity_km_s": [0, 7.546053, 1.0],
}
ELEMENTS = "/api/v1/orbital-elements/state-to-elements"


def small_server(limits: Limits, seconds: float = 0.0):
    """A server whose only calculation takes ``seconds`` and counts how often it ran."""
    app = FastAPI()
    app.state.runs, app.state.together, app.state.most = 0, 0, 0

    @app.post("/work")
    async def work(body: dict):
        app.state.runs += 1
        app.state.together += 1
        app.state.most = max(app.state.most, app.state.together)
        await asyncio.sleep(seconds)
        app.state.together -= 1
        return body

    return app, PublicService(app, limits)


def ask_together(service, bodies, visitors=None):
    async def run():
        transport = httpx.ASGITransport(app=service)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            names = visitors or [f"10.0.0.{i}" for i in range(len(bodies))]
            return await asyncio.gather(
                *(
                    client.post("/work", json=body, headers={"X-Real-IP": name})
                    for body, name in zip(bodies, names, strict=True)
                )
            )

    return asyncio.run(run())


def test_allowance_is_spent_and_earned_back():
    now = [0.0]
    allowances = Allowances(Limits(burst_s=10, earned_per_s=0.5), clock=lambda: now[0])
    assert allowances.left_s("a") == 10
    allowances.spend("a", 13)
    assert allowances.left_s("a") == -3
    assert allowances.pause_s("a") == 7
    assert allowances.pause_s("b") == 0
    now[0] = 6.0
    assert allowances.pause_s("a") == 1
    now[0] = 7.0
    assert allowances.pause_s("a") == 0
    now[0] = 1000.0
    assert allowances.left_s("a") == 10


def test_only_recent_visitors_are_remembered():
    allowances = Allowances(Limits(visitors=2, burst_s=1))
    for name in ("a", "b", "c"):
        allowances.spend(name, 5)
    assert allowances.left_s("a") == 1
    assert allowances.left_s("c") < 0


def test_answers_stay_within_their_total_size():
    answers = Answers(80)
    for name in range(12):
        answers.keep(bytes([name]), b"x" * 10)
    assert answers.get(bytes([3])) is None
    assert answers.get(bytes([4])) == b"x" * 10
    answers.keep(b"large", b"x" * 11)
    assert answers.get(b"large") is None
    assert answers.get(None) is None


@pytest.mark.parametrize(
    ("reported", "visitor"),
    [
        ("203.0.113.9", "203.0.113.9"),
        ("2001:db8:1:2:3:4:5:6", "2001:db8:1:2::/64"),
        ("", "192.0.2.1"),
        ("not an address", "not an address"),
    ],
)
def test_visitor_address(reported, visitor):
    scope = {"client": ("192.0.2.1", 5), "headers": [(b"x-real-ip", reported.encode())]}
    assert visitor_of(scope, "X-Real-IP") == visitor


def test_calculations_wait_for_a_free_place():
    app, service = small_server(Limits(running=2), 0.05)
    replies = ask_together(service, [{"n": n} for n in range(6)])
    assert [reply.json() for reply in replies] == [{"n": n} for n in range(6)]
    assert app.state.most == 2


def test_a_full_queue_and_a_long_wait_are_refused():
    app, service = small_server(Limits(running=1, waiting=1), 0.1)
    codes = sorted(r.status_code for r in ask_together(service, [{"n": n} for n in range(4)]))
    assert codes == [200, 200, 503, 503]
    app, service = small_server(Limits(running=1, longest_wait_s=0.02), 0.15)
    replies = ask_together(service, [{"n": 1}, {"n": 2}])
    assert sorted(reply.status_code for reply in replies) == [200, 503]
    assert app.state.runs == 1
    refused = next(reply for reply in replies if reply.status_code == 503)
    assert "Try again" in refused.json()["detail"]
    # The place that was never taken is not given back either.
    assert ask_together(service, [{"n": 3}])[0].status_code == 200


def test_equal_requests_are_calculated_once():
    app, service = small_server(Limits(running=1), 0.03)
    replies = ask_together(service, [{"n": 1}] * 5)
    assert {reply.text for reply in replies} == {'{"n":1}'}
    assert app.state.runs == 1


def test_one_visitor_cannot_take_everything():
    app, service = small_server(Limits(running=1, burst_s=0.05, earned_per_s=0.01), 0.04)
    bodies = [{"n": n} for n in range(6)]
    replies = ask_together(service, bodies, ["10.0.0.1"] * 6)
    codes = [reply.status_code for reply in replies]
    assert codes.count(200) == app.state.runs == 2
    assert codes.count(429) == 4
    refused = next(reply for reply in replies if reply.status_code == 429)
    assert int(refused.headers["retry-after"]) >= 1
    assert ask_together(service, [{"n": 9}], ["10.0.0.2"])[0].status_code == 200


def test_one_visitor_cannot_fill_the_queue():
    _, service = small_server(Limits(running=1, waiting=8, waiting_each=2), 0.1)
    bodies = [{"n": n} for n in range(7)]
    answers = ask_together(service, bodies, ["10.0.0.1"] * 6 + ["10.0.0.2"])
    statuses = [answer.status_code for answer in answers]
    assert statuses[:6].count(200) == 3 and statuses[:6].count(429) == 3
    assert statuses[6] == 200
    assert not service._waiting


def test_time_together_is_shared():
    """Two calculations at once take twice as long, which is not the fault of either visitor."""
    now = [0.0]
    clock = SharedClock(lambda: now[0])
    first = clock.start()
    now[0] = 2.0
    second = clock.start()
    now[0] = 6.0
    assert clock.stop(first) == 2 + 4 / 2
    now[0] = 7.0
    assert clock.stop(second) == 4 / 2 + 1
    now[0] = 50.0
    assert clock.stop(clock.start()) == 0


def test_a_used_up_allowance_still_gets_remembered_answers():
    app, service = small_server(Limits(burst_s=1000))
    known, new, visitor = {"a": 1}, {"a": 2}, "10.0.0.1"

    def ask():
        return ask_together(service, [known, new], [visitor] * 2)

    assert ask_together(service, [known], [visitor])[0].status_code == 200
    service.allowances.spend(visitor, 1500)
    again, refused = ask()
    assert (again.status_code, again.json()) == (200, known)
    assert refused.status_code == 429
    # Far behind, even a remembered answer has to wait.
    service.allowances.spend(visitor, 1000)
    assert [reply.status_code for reply in ask()] == [429, 429]
    assert app.state.runs == 1


def test_large_requests_are_refused():
    app, service = small_server(Limits(largest_request=50))
    replies = ask_together(service, [{"text": "x" * 100}])
    assert replies[0].status_code == 413
    assert app.state.runs == 0


def test_a_failed_calculation_gives_its_place_back():
    app = FastAPI()

    @app.post("/work")
    async def work():
        raise RuntimeError("broken")

    service = PublicService(app, Limits(running=1))
    for _ in range(3):
        with pytest.raises(RuntimeError):
            ask_together(service, [{}])


@pytest.fixture
def web():
    settings = Settings(public_service=True, cors_origins=SITE, _env_file=None)
    with TestClient(create_app(settings)) as client:
        yield client


def test_web_version_gives_the_same_answers_as_a_local_server(web):
    local = TestClient(create_app(Settings(_env_file=None)))
    first = web.post(ELEMENTS, json=STATE, headers={"Origin": SITE})
    began = time.monotonic()
    again = web.post(ELEMENTS, json=STATE, headers={"Origin": SITE})
    assert time.monotonic() - began < 1
    assert first.status_code == again.status_code == 200
    assert first.json() == again.json() == local.post(ELEMENTS, json=STATE).json()
    assert again.headers["access-control-allow-origin"] == SITE
    assert again.headers["content-encoding"] == "gzip"


def test_web_version_reports_problems_readably(web):
    wrong = web.post(ELEMENTS, json={**STATE, "velocity_km_s": [0, 0, 0]}, headers={"Origin": SITE})
    assert wrong.status_code == 422
    assert isinstance(wrong.json()["detail"], str)
    large = web.post(ELEMENTS, content=json.dumps({"x": "y" * 200_000}), headers={"Origin": SITE})
    assert large.status_code == 413
    assert large.headers["access-control-allow-origin"] == SITE
    other = web.post(ELEMENTS, json=STATE, headers={"Origin": "https://other.example"})
    assert "access-control-allow-origin" not in other.headers


def test_web_version_downloads_no_astronomy_files(web):
    assert web.get("/health").status_code == 200
    assert conf.allow_internet is False
