"""Rebuild backend/src/astrodynamics/data/flown_trajectories.json from JPL Horizons.

Run from ``backend`` with ``uv run python ../scripts/fetch_flown_trajectories.py``. It needs the
network; the application itself never does. Only two things are kept for each flight: the tracked
state right before and after each burn, and sparse positions to compare our own path with. The
Moon's position comes along because a pass 130 km above it needs better than the built-in ephemeris.
"""

import json
import ssl
import time
import urllib.parse
import urllib.request
from pathlib import Path

import certifi
import numpy as np
from astropy.time import Time, TimeDelta

TARGET = Path(__file__).parents[1] / "backend/src/astrodynamics/data/flown_trajectories.json"
# Each burn is the UTC pair of table epochs around it. Jumps between Horizons segments that are not
# clearly burns are listed as small steps: the replay restarts there too, and says how often.
FLIGHTS = {
    "artemis-1": {
        "command": "-1023",
        "start": "2022-11-16 08:50",
        "stop": "2022-12-11 17:15",
        "step": 15,
        "check_hours": 3,
        "last": "2022-12-11 16:15",
        "small_steps": [
            ("2022-11-20 12:03", "2022-11-20 12:18"),
            ("2022-11-21 16:48", "2022-11-21 17:03"),
            ("2022-11-22 05:48", "2022-11-22 06:03"),
            ("2022-12-04 16:33", "2022-12-04 16:48"),
            ("2022-12-05 10:33", "2022-12-05 10:48"),
        ],
        "burns": [
            ("2022-11-16 14:18", "2022-11-16 14:48"),
            ("2022-11-21 12:33", "2022-11-21 13:03"),
            ("2022-11-24 21:48", "2022-11-24 22:03"),
            ("2022-11-25 21:48", "2022-11-25 22:03"),
            ("2022-11-30 21:48", "2022-11-30 22:03"),
            ("2022-12-01 21:48", "2022-12-01 22:03"),
            ("2022-12-05 16:33", "2022-12-05 17:03"),
            ("2022-12-10 20:18", "2022-12-10 20:33"),
        ],
    },
    "artemis-2": {
        "command": "-1024",
        "start": "2026-04-02 02:00",
        "stop": "2026-04-10 23:50",
        "step": 15,
        "check_hours": 3,
        "first": "2026-04-02 03:58",
        "last": "2026-04-10 23:13",
        "small_steps": [],
        "burns": [
            ("2026-04-02 11:28", "2026-04-02 13:13"),
            ("2026-04-02 23:43", "2026-04-02 23:58"),
            ("2026-04-06 02:58", "2026-04-06 03:13"),
            ("2026-04-07 23:58", "2026-04-08 00:13"),
            ("2026-04-10 02:43", "2026-04-10 03:28"),
            ("2026-04-10 18:43", "2026-04-10 18:58"),
        ],
    },
    "capstone": {
        "command": "-1176",
        "start": "2022-07-04 18:00",
        "stop": "2022-12-01 00:00",
        "step": 120,
        "check_hours": 24,
        "last": "2022-11-26 17:58",
        "small_steps": [
            ("2022-07-09 13:58", "2022-07-09 15:58"),
            ("2022-07-09 21:58", "2022-07-09 23:58"),
            ("2022-10-07 05:58", "2022-10-07 07:58"),
            ("2022-10-11 03:58", "2022-10-11 05:58"),
            ("2022-10-13 19:58", "2022-10-13 21:58"),
            ("2022-10-28 15:58", "2022-10-28 17:58"),
            ("2022-11-14 11:58", "2022-11-14 13:58"),
            ("2022-11-15 23:58", "2022-11-16 01:58"),
            ("2022-11-20 13:58", "2022-11-20 17:58"),
        ],
        "burns": [
            ("2022-07-07 13:58", "2022-07-07 15:58"),
            ("2022-07-12 13:58", "2022-07-12 15:58"),
            ("2022-07-25 23:58", "2022-07-26 01:58"),
            ("2022-09-08 19:58", "2022-09-08 21:58"),
            ("2022-10-27 15:58", "2022-10-27 17:58"),
            ("2022-11-13 23:58", "2022-11-14 01:58"),
            ("2022-11-18 17:58", "2022-11-18 19:58"),
        ],
    },
}
TOURS = {
    "voyager-2": ("-32", "1977-08-23", "1989-08-20", "60d"),
    "voyager-1": ("-31", "1977-09-08", "1980-11-10", "20d"),
    "perseverance": ("-168", "2020-07-31", "2021-02-17", "6d"),
}


def moon_span(flight):
    """A day of margin on both sides, so that the interpolation is good at the ends."""
    return [
        (Time(flight[key]) + sign).strftime("%Y-%m-%d %H:%M")
        for key, sign in (
            ("start", TimeDelta(-1, format="jd")),
            ("stop", TimeDelta(1, format="jd")),
        )
    ]


def positions(rows):
    """Epoch at full precision (a rounded Julian date moves the Moon by km) and metre-level km."""
    return [[row[0], *np.round(row[1:4], 3).tolist()] for row in rows]


def horizons(command, center, start, stop, step):
    """[Julian date TDB, x, y, z, vx, vy, vz] rows in km and km/s, ICRF axes."""
    query = {
        "format": "text",
        "COMMAND": f"'{command}'",
        "OBJ_DATA": "'NO'",
        "MAKE_EPHEM": "'YES'",
        "EPHEM_TYPE": "'VECTORS'",
        "CENTER": f"'{center}'",
        "START_TIME": f"'{start}'",
        "STOP_TIME": f"'{stop}'",
        "STEP_SIZE": f"'{step}'",
        "VEC_TABLE": "'2'",
        "REF_PLANE": "'FRAME'",
        "REF_SYSTEM": "'ICRF'",
        "OUT_UNITS": "'KM-S'",
        "CSV_FORMAT": "'YES'",
    }
    url = "https://ssd.jpl.nasa.gov/api/horizons.api?" + urllib.parse.urlencode(query)
    trusted = ssl.create_default_context(cafile=certifi.where())
    text = urllib.request.urlopen(url, timeout=60, context=trusted).read().decode()
    if "$$SOE" not in text:
        raise SystemExit(text[-800:])
    time.sleep(1)
    lines = text.split("$$SOE")[1].split("$$EOE")[0].strip().splitlines()
    return np.array([[float(p[0]), *map(float, p[2:8])] for p in (row.split(",") for row in lines)])


def main():
    output = {
        "source": "NASA/JPL Horizons, ICRF axes, km and km/s, TDB",
        "flights": {},
        "tours": {},
    }
    for name, flight in FLIGHTS.items():
        rows = horizons(
            flight["command"], "500@399", flight["start"], flight["stop"], f"{flight['step']}m"
        )

        def nearest(label, rows=rows, step=flight["step"]):
            jd = Time(label, scale="utc").tdb.jd
            index = int(np.argmin(np.abs(rows[:, 0] - jd)))
            assert abs(rows[index, 0] - jd) * 1440 < step / 2, label
            return index

        first = nearest(flight["first"]) if "first" in flight else 0
        last = nearest(flight["last"])
        every = round(flight["check_hours"] * 60 / flight["step"])
        output["flights"][name] = {
            "start": rows[first].tolist(),
            "end_jd": rows[last, 0],
            "burns": [
                {"before": rows[nearest(a)].tolist(), "after": rows[nearest(b)].tolist()}
                for a, b in flight["burns"]
            ],
            "small_steps": [
                {"before": rows[nearest(a)].tolist(), "after": rows[nearest(b)].tolist()}
                for a, b in flight["small_steps"]
            ],
            "moon": positions(horizons("301", "500@399", *moon_span(flight), "6h")),
            "checks": positions(rows[first : last + 1 : every]),
        }
    for name, (command, start, stop, step) in TOURS.items():
        rows = horizons(command, "500@10", start, stop, step)
        output["tours"][name] = [[row[0], *np.round(row[1:4]).tolist()] for row in rows]
    TARGET.write_text(json.dumps(output, separators=(",", ":")) + "\n")
    print(TARGET, TARGET.stat().st_size // 1000, "kB")


if __name__ == "__main__":
    main()
