from datetime import date

import pytest

from astrodynamics.porkchop import evaluate_earth_mars_grid


def test_grid_generation_is_inclusive_and_rectangular() -> None:
    result = evaluate_earth_mars_grid(
        departure_start=date(2033, 4, 25),
        departure_end=date(2033, 4, 27),
        minimum_tof_days=274,
        maximum_tof_days=276,
        departure_step_days=1,
        tof_step_days=1,
    )

    assert result.attempted_solution_count == 9
    assert result.successful_solution_count + result.failed_solution_count == 9
    assert result.grid.departure_dates == ["2033-04-25", "2033-04-26", "2033-04-27"]
    assert result.grid.tof_days == [274, 275, 276]
    assert result.grid.arrival_dates[1][1] == "2034-01-26"
    assert len(result.grid.c3_km2_s2) == 3
    assert all(len(row) == 3 for row in result.grid.c3_km2_s2)


@pytest.mark.slow
def test_2033_reference_case_regression() -> None:
    """Guard the published launch-window region without brittle exact equality.

    Astropy ephemeris releases, Lambert stopping tolerances, grid conventions,
    and time-scale tables can move the numerical result slightly. These ranges
    validate the physical island and the requested five-day grid instead.
    """

    result = evaluate_earth_mars_grid(
        departure_start=date(2033, 1, 1),
        departure_end=date(2033, 12, 31),
        minimum_tof_days=150,
        maximum_tof_days=400,
        departure_step_days=5,
        tof_step_days=5,
    )
    best = result.best_candidate

    assert best is not None
    assert date(2033, 4, 24) <= date.fromisoformat(best.departure_date) <= date(2033, 4, 29)
    assert date(2034, 1, 24) <= date.fromisoformat(best.arrival_date) <= date(2034, 1, 29)
    assert 270 <= best.tof_days <= 280
    assert 7.7 <= best.c3_km2_s2 <= 7.9
    assert 2.75 <= best.departure_v_inf_km_s <= 2.82
    assert 4.3 <= best.arrival_v_inf_km_s <= 4.45
    assert result.attempted_solution_count == 3_723
