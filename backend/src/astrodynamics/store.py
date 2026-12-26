"""Something is made, stored, used and sometimes lost: one calculation for batteries and memories.

A store holds between zero and its capacity. Time is cut into pieces in which both rates are
constant. In each piece the store takes in what is left over, or gives out what is missing:

* made more than wanted: the surplus goes into the store. Once it is full, the rest is lost.
* wanted more than made: the store gives the difference. Once it is empty, the rest is unmet.

Within a piece the level changes at a constant rate, so the moment of "full" or "empty" is exact.
The books always close:

    made = delivered + (level at the end - level at the start) + wasted on the way in + lost

Units are up to the caller, as long as rates are amounts per second: bit and bit/s, or J and W.
"""

from dataclasses import dataclass

import numpy as np

from astrodynamics.exceptions import ValidationError


@dataclass(frozen=True)
class StoreRun:
    """Levels at ``time_s`` with straight lines between them. Sums run from the first moment."""

    time_s: np.ndarray
    level: np.ndarray
    delivered: np.ndarray
    lost: np.ndarray
    unmet: np.ndarray
    made: float
    wasted: float

    def level_at(self, seconds):
        return np.interp(seconds, self.time_s, self.level)

    def lost_between(self, start_s: float, end_s: float) -> float:
        first, last = np.interp([start_s, end_s], self.time_s, self.lost)
        return float(last - first)

    def delivered_at(self, seconds: float) -> float | None:
        """When everything in the store at this moment has left it, oldest first. None if never."""
        goal = float(np.interp(seconds, self.time_s, self.delivered) + self.level_at(seconds))
        tolerance = 1e-9 * max(1.0, abs(goal))
        if goal > self.delivered[-1] + tolerance:
            return None
        index = int(np.searchsorted(self.delivered, goal - tolerance))
        if index == 0:
            return float(self.time_s[0])
        before, after = self.delivered[index - 1], self.delivered[index]
        share = (goal - before) / (after - before) if after > before else 1.0
        start, end = self.time_s[index - 1], self.time_s[index]
        return max(float(seconds), float(start + min(1.0, max(0.0, share)) * (end - start)))

    def first_empty_s(self) -> float | None:
        """The first moment at which something was wanted and could not be given."""
        short = np.flatnonzero(np.diff(self.unmet) > 0)
        return float(self.time_s[short[0]]) if len(short) else None


def simulate_store(
    edges_s, made_per_s, wanted_per_s, capacity: float, start: float = 0.0, intake: float = 1.0
) -> StoreRun:
    """Follow a store through pieces of time. There is one more edge than there are rates.

    ``intake`` is the share of the surplus that really arrives in the store, for example the
    charge efficiency of a battery. The rest is wasted. Direct use is free of this loss.
    """
    edges = np.asarray(edges_s, dtype=float)
    made = np.asarray(made_per_s, dtype=float)
    wanted = np.asarray(wanted_per_s, dtype=float)
    if edges.ndim != 1 or len(edges) < 2 or not len(made) == len(wanted) == len(edges) - 1:
        raise ValidationError("A store needs one more time than it has rates.")
    if not (np.all(np.isfinite(edges)) and np.all(np.isfinite(made + wanted))):
        raise ValidationError("Store times and rates must be finite.")
    if np.any(np.diff(edges) < 0) or np.any(made < 0) or np.any(wanted < 0):
        raise ValidationError("Store times must rise and rates must not be negative.")
    if not (np.isfinite(capacity) and capacity > 0 and 0 <= start <= capacity):
        raise ValidationError("A store must start between empty and full.")
    if not 0 < intake <= 1:
        raise ValidationError("The share that arrives in a store must be above 0 and up to 1.")

    times, levels = [float(edges[0])], [float(start)]
    delivered, lost, unmet = [0.0], [0.0], [0.0]
    level, given, gone, missing, wasted = float(start), 0.0, 0.0, 0.0, 0.0
    pieces = zip(
        edges[:-1].tolist(), edges[1:].tolist(), made.tolist(), wanted.tolist(), strict=True
    )
    for begin, end, inflow, outflow in pieces:
        now = begin
        while now < end:
            surplus = inflow - outflow
            rest = end - now
            if surplus > 0:
                gain = surplus * intake
                room = (capacity - level) / gain
                if room > 0:
                    step = min(rest, room)
                    level = capacity if step == room else level + gain * step
                    wasted += surplus * (1 - intake) * step
                else:
                    step = rest
                    gone += surplus * step
                given += outflow * step
            elif surplus < 0:
                left = level / -surplus
                if left > 0:
                    step = min(rest, left)
                    level = 0.0 if step == left else level + surplus * step
                    given += outflow * step
                else:
                    step = rest
                    given += inflow * step
                    missing -= surplus * step
            else:
                step = rest
                given += outflow * step
            # Do not let a step that is lost in rounding stop the clock.
            now = end if now + step == now or step == rest else now + step
            times.append(now)
            levels.append(level)
            delivered.append(given)
            lost.append(gone)
            unmet.append(missing)
    return StoreRun(
        np.array(times),
        np.array(levels),
        np.array(delivered),
        np.array(lost),
        np.array(unmet),
        float(np.sum(made * np.diff(edges))),
        wasted,
    )


def rates_from_windows(sources, duration_s: float) -> tuple[np.ndarray, list[np.ndarray]]:
    """Edges and piecewise constant rates of several ``(windows, rate)`` pairs over one study."""
    marks = {0.0, float(duration_s)}
    for windows, _ in sources:
        for start, end in windows:
            marks.update((min(max(0.0, start), duration_s), min(max(0.0, end), duration_s)))
    edges = np.array(sorted(marks))
    middle = (edges[1:] + edges[:-1]) / 2
    rates = []
    for windows, rate in sources:
        on = np.zeros(len(middle), dtype=bool)
        for start, end in windows:
            low, high = np.searchsorted(middle, [start, end])
            on[low:high] = True
        rates.append(np.where(on, float(rate), 0.0))
    return edges, rates
