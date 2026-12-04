"""Explicit unit conversion helpers used at package boundaries."""

from astrodynamics.constants import DAY_S


def days_to_seconds(days: float) -> float:
    """Convert elapsed Julian days to seconds without any hidden rounding."""

    return days * DAY_S


def seconds_to_days(seconds: float) -> float:
    """Convert seconds to elapsed Julian days."""

    return seconds / DAY_S
