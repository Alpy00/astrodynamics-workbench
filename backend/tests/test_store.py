import numpy as np
import pytest

from astrodynamics.exceptions import ValidationError
from astrodynamics.store import rates_from_windows, simulate_store


def books(run, start):
    return run.delivered[-1] + (run.level[-1] - start) + run.wasted + run.lost[-1]


def test_fills_overflows_and_empties_at_the_right_moments():
    # 10 units room: +2 for 10 s fills it after 5 s, then -1 for 20 s empties it after 10 s.
    run = simulate_store([0, 10, 30], [2, 0], [0, 1], 10)
    assert run.time_s.tolist() == [0, 5, 10, 20, 30]
    assert run.level.tolist() == [0, 10, 10, 0, 0]
    assert run.lost[-1] == 10
    assert run.unmet[-1] == 10
    assert run.first_empty_s() == 20
    assert books(run, 0) == run.made == 20


def test_direct_use_does_not_pass_through_the_store():
    run = simulate_store([0, 10], [3], [3], 5, start=2, intake=0.5)
    assert run.level[-1] == 2
    assert run.delivered[-1] == 30
    assert run.wasted == 0


def test_a_battery_wastes_part_of_what_goes_in():
    run = simulate_store([0, 10, 20], [5, 0], [1, 1], 100, intake=0.9)
    assert run.level_at(10) == pytest.approx(36)
    assert run.wasted == pytest.approx(4)
    assert run.level[-1] == pytest.approx(26)
    assert books(run, 0) == pytest.approx(run.made)


def test_the_books_close_for_random_histories():
    random = np.random.default_rng(7)
    for _ in range(200):
        count = int(random.integers(1, 40))
        edges = np.concatenate([[0], np.cumsum(random.uniform(0.01, 50, count))])
        made = random.uniform(0, 10, count) * (random.random(count) > 0.3)
        wanted = random.uniform(0, 10, count) * (random.random(count) > 0.3)
        capacity = float(random.uniform(1, 200))
        start = float(random.uniform(0, capacity))
        run = simulate_store(edges, made, wanted, capacity, start, float(random.uniform(0.3, 1)))
        assert books(run, start) == pytest.approx(run.made, abs=1e-8)
        asked = float(np.sum(wanted * np.diff(edges)))
        assert run.delivered[-1] + run.unmet[-1] == pytest.approx(asked, abs=1e-8)
        assert run.level.min() >= 0
        assert run.level.max() <= capacity
        assert np.all(np.diff(run.time_s) >= 0)


def test_oldest_first():
    # 100 units by 10 s. Nothing leaves until 50 s, then 5 per second.
    run = simulate_store([0, 10, 50, 100], [10, 0, 0], [0, 0, 5], 1000)
    assert run.delivered_at(5) == pytest.approx(60)
    assert run.delivered_at(10) == pytest.approx(70)
    never = simulate_store([0, 10, 20], [10, 0], [0, 1], 1000)
    assert never.delivered_at(10) is None


def test_windows_become_rates():
    edges, (a, b) = rates_from_windows([([(2, 5), (4, 6)], 3), ([(5, 20)], 7)], 10)
    assert edges.tolist() == [0, 2, 4, 5, 6, 10]
    assert a.tolist() == [0, 3, 3, 3, 0]
    assert b.tolist() == [0, 0, 0, 7, 7]


@pytest.mark.parametrize(
    "arguments",
    [
        ([0, 1], [1, 2], [0, 0], 5),
        ([0, 1], [-1], [0], 5),
        ([1, 0], [1], [0], 5),
        ([0, 1], [1], [0], 0),
        ([0, 1], [1], [0], 5, 6),
        ([0, 1], [1], [0], 5, 0, 0),
        ([0, 1], [float("nan")], [0], 5),
    ],
)
def test_impossible_stores_are_refused(arguments):
    with pytest.raises(ValidationError):
        simulate_store(*arguments)
