"""Time windows: joining them, overlapping them and measuring what is left over.

A window is a pair ``(start, end)`` in seconds from the start of a study. A study runs from 0 to
its duration. Windows that touch are one window, and a moment covered twice counts once.
"""

from collections.abc import Callable, Iterable
from itertools import pairwise
from math import isfinite

import numpy as np
from scipy.optimize import brentq, minimize_scalar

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


def windows_above(
    function: Callable[[np.ndarray], np.ndarray], times: np.ndarray, level: float
) -> list[Window]:
    """Times (s) at which a smooth function is at or above a level.

    ``function`` takes an array of times. ``times`` are ascending samples that must be close enough
    to show every peak. Peaks are refined before the crossings are solved, so a short stay above
    the level between two samples is found. A short dip below it between two samples is not.
    """

    def value(t: float) -> float:
        return float(np.asarray(function(np.array([t])))[0])

    times = np.asarray(times, dtype=float)
    samples = np.asarray(function(times), dtype=float)
    points = list(zip(times.tolist(), samples.tolist(), strict=True))
    inner = samples[1:-1]
    for index in np.where((inner >= samples[:-2]) & (inner >= samples[2:]))[0] + 1:
        # A peak matters only when no sample beside it is above the level already.
        if samples[index] >= level:
            continue
        peak = minimize_scalar(
            lambda t: -value(t),
            bounds=(times[index - 1], times[index + 1]),
            method="bounded",
            options={"xatol": 0.01},
        )
        points.append((float(peak.x), -float(peak.fun)))
    points.sort()
    found, start = [], points[0][0] if points[0][1] >= level else None
    for (t0, v0), (t1, v1) in pairwise(points):
        if (v0 >= level) == (v1 >= level):
            continue
        crossing = float(brentq(lambda t: value(t) - level, t0, t1, xtol=0.005))
        if v1 >= level:
            start = crossing
        elif start is not None:
            found.append((start, crossing))
            start = None
    if start is not None:
        found.append((start, points[-1][0]))
    return [(a, b) for a, b in found if b > a]
