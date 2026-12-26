"""Time windows: joining them, overlapping them and measuring what is left over.

A window is a pair ``(start, end)`` in seconds from the start of a study. A study runs from 0 to
its duration. Windows that touch are one window, and a moment covered twice counts once.
"""

from collections.abc import Callable, Iterable
from math import isfinite

import numpy as np

from astrodynamics.exceptions import ValidationError

Window = tuple[float, float]


def merge_windows(windows: Iterable[Window], duration_s: float) -> list[Window]:
    """Cut windows to the study, then join those that overlap or touch. Empty ones are dropped."""
    if not isfinite(duration_s) or duration_s <= 0:
        raise ValidationError("The study must last longer than zero seconds.")
    clipped = []
    for start, end in windows:
        if not (isfinite(start) and isfinite(end)) or end < start:
            raise ValidationError("A time window must end after it starts.")
        start, end = max(0.0, float(start)), min(float(duration_s), float(end))
        if end > start:
            clipped.append((start, end))
    merged: list[Window] = []
    for start, end in sorted(clipped):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def overlap_windows(
    first: Iterable[Window], second: Iterable[Window], duration_s: float
) -> list[Window]:
    """Times that lie in both sets of windows."""
    a, b = merge_windows(first, duration_s), merge_windows(second, duration_s)
    found, i, j = [], 0, 0
    while i < len(a) and j < len(b):
        start, end = max(a[i][0], b[j][0]), min(a[i][1], b[j][1])
        if end > start:
            found.append((start, end))
        if a[i][1] <= b[j][1]:
            i += 1
        else:
            j += 1
    return found


def total_seconds(windows: Iterable[Window]) -> float:
    """Summed length. Merge first when a moment must count only once."""
    return float(sum(end - start for start, end in windows))


def find_gaps(windows: Iterable[Window], duration_s: float) -> list[Window]:
    """Everything outside the windows, with the pieces before the first and after the last."""
    edge, gaps = 0.0, []
    for start, end in merge_windows(windows, duration_s):
        if start > edge:
            gaps.append((edge, start))
        edge = end
    if edge < duration_s:
        gaps.append((edge, float(duration_s)))
    return gaps


def longest_gap(windows: Iterable[Window], duration_s: float) -> Window | None:
    """The longest gap, and the earliest one when several are equally long. None without a gap."""
    return max(find_gaps(windows, duration_s), key=lambda gap: gap[1] - gap[0], default=None)


def _highest(function, low: np.ndarray, high: np.ndarray, tolerance: float) -> np.ndarray:
    """Time of the highest value inside each bracket, by golden sections on all of them at once."""
    ratio = (np.sqrt(5) - 1) / 2
    low, high = low.copy(), high.copy()
    left, right = high - ratio * (high - low), low + ratio * (high - low)
    at_left, at_right = function(left), function(right)
    while np.max(high - low) > tolerance:
        rising = at_left < at_right
        low, high = np.where(rising, left, low), np.where(rising, high, right)
        fresh = np.where(rising, low + ratio * (high - low), high - ratio * (high - low))
        value = function(fresh)
        left, right = np.where(rising, right, fresh), np.where(rising, fresh, left)
        at_left, at_right = np.where(rising, at_right, value), np.where(rising, value, at_left)
    return (low + high) / 2


def windows_above(
    function: Callable[[np.ndarray], np.ndarray], times: np.ndarray, level: float
) -> list[Window]:
    """Times (s) at which a smooth function is at or above a level.

    ``function`` takes an array of times. ``times`` are ascending samples that must be close enough
    to show every peak. Peaks are refined before the crossings are solved, so a short stay above
    the level between two samples is found. A short dip below it between two samples is not.
    All peaks are refined together, and so are all crossings, to about 0.005 s.
    """

    def value(t: np.ndarray) -> np.ndarray:
        # Some orbit functions only take ascending times.
        order = np.argsort(t, kind="stable")
        found = np.empty(len(t))
        found[order] = function(t[order])
        return found

    times = np.asarray(times, dtype=float)
    samples = value(times)
    inner = samples[1:-1]
    # A peak matters only when it lies below the level: it may still rise above it between samples.
    peak = 1 + np.flatnonzero((inner >= samples[:-2]) & (inner >= samples[2:]) & (inner < level))
    if len(peak):
        moments = _highest(value, times[peak - 1], times[peak + 1], 0.01)
        order = np.argsort(np.concatenate((times, moments)), kind="stable")
        times = np.concatenate((times, moments))[order]
        samples = np.concatenate((samples, value(moments)))[order]
    above = samples >= level
    change = np.flatnonzero(above[1:] != above[:-1])
    edges = np.empty(0)
    if len(change):
        low, high, rising = times[change], times[change + 1], above[change + 1]
        while np.max(high - low) > 0.005:
            middle = (low + high) / 2
            passed = (value(middle) >= level) == rising
            low, high = np.where(passed, low, middle), np.where(passed, middle, high)
        edges = (low + high) / 2
    bounds = [
        *([float(times[0])] if above[0] else []),
        *edges.tolist(),
        *([float(times[-1])] if above[-1] else []),
    ]
    return [(a, b) for a, b in zip(bounds[::2], bounds[1::2], strict=True) if b > a]
