"""Scientific input validation independent of API schemas."""

from datetime import date, timedelta

from astrodynamics.exceptions import ValidationError


def validate_search_grid(
    departure_start: date,
    departure_end: date,
    minimum_tof_days: int,
    maximum_tof_days: int,
    departure_step_days: int,
    tof_step_days: int,
    *,
    maximum_cells: int = 10_000,
) -> None:
    """Validate an inclusive departure/TOF grid and enforce a safe size limit."""

    if departure_end < departure_start:
        raise ValidationError("Departure end date must not precede the start date.")
    if maximum_tof_days < minimum_tof_days:
        raise ValidationError("Maximum time of flight must not be below the minimum.")
    if minimum_tof_days <= 0 or departure_step_days <= 0 or tof_step_days <= 0:
        raise ValidationError("Times of flight and grid steps must be positive.")
    validate_mission_epochs(departure_start, minimum_tof_days)
    validate_mission_epochs(departure_end, maximum_tof_days)
    departure_count = (departure_end - departure_start).days // departure_step_days + 1
    tof_count = (maximum_tof_days - minimum_tof_days) // tof_step_days + 1
    if departure_count * tof_count > maximum_cells:
        raise ValidationError(
            f"Grid contains {departure_count * tof_count} cells; limit is {maximum_cells}."
        )


def validate_mission_epochs(departure: date, tof_days: int) -> date:
    """Limit UTC civil mission dates to 1972-2099; return the arrival date.

    This keeps modern UTC inputs within the 1900-2100 accuracy interval of
    ERFA epv00. Future UTC-TDB conversion uses the installed leap-second table.
    """
    if not isinstance(tof_days, int) or not 0 < tof_days <= 1500:
        raise ValidationError("Time of flight must be an integer from 1 to 1500 civil days.")
    if not date(1972, 1, 1) <= departure <= date(2099, 12, 31):
        raise ValidationError("Departure and arrival must be within 1972-2099.")
    arrival = departure + timedelta(days=tof_days)
    if arrival > date(2099, 12, 31):
        raise ValidationError("Departure and arrival must be within 1972-2099.")
    return arrival
