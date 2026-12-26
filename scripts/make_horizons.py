"""Measure the skyline of every town in the list of ground stations.

Run from the backend folder: uv run python ../scripts/make_horizons.py [folder for map tiles]
It reads the towns from frontend/lib/cities.ts, downloads their height maps (Terrain Tiles, open
data on Amazon S3, about 2.5 MB each) and writes backend/src/astrodynamics/data/horizons.json.
Only needed again if the list of towns changes. Tiles are kept in the folder, if one is given.
"""

from __future__ import annotations

import json
import re
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from functools import partial
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend/src"))

from api.terrain_data import STORED, _download, measure_skyline, place_key  # noqa: E402

TOWN = re.compile(r'\["([^"]+)", (-?[\d.]+), (-?[\d.]+), "[^"]+"\]')


def measure(town: tuple[str, float, float], folder: Path) -> dict:
    def read(tile: tuple[int, int, int]) -> bytes:
        file = folder / "{}-{}-{}.png".format(*tile)
        if not file.exists():
            file.write_bytes(_download(tile))
        return file.read_bytes()

    name, latitude, longitude = town
    found = measure_skyline(latitude, longitude, read)
    return {"name": name, "ground_m": found.ground_m, "angles_deg": found.angles_deg}


def listed_towns() -> list[tuple[str, float, float]]:
    found = TOWN.findall((ROOT / "frontend/lib/cities.ts").read_text())
    return [(name, float(latitude), float(longitude)) for name, latitude, longitude in found]


def main() -> None:
    towns = listed_towns()
    folder = Path(sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp())
    folder.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(max_workers=5) as pool:
        found = list(pool.map(partial(measure, folder=folder), towns))
    for place in found:
        top = max(place["angles_deg"])
        side = place["angles_deg"].index(top)
        print(f"{place['name']:24} {place['ground_m']:6.0f} m  {top:5.1f}° at {side}°")
    places = {place_key(*town[1:]): place for town, place in zip(towns, found, strict=True)}
    source = "Terrain Tiles, https://registry.opendata.aws/terrain-tiles"
    note = "Skyline angles in deg from north over east, in steps of 1 deg, for an antenna 10 m high"
    record = {"source": source, "read": time.strftime("%Y-%m-%d"), "note": note, "places": places}
    STORED.write_text(json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n")
    size = sum(file.stat().st_size for file in folder.iterdir()) / 1e6
    print(
        f"{len(places)} places, {STORED.stat().st_size / 1000:.0f} kB written, {size:.0f} MB read"
    )


if __name__ == "__main__":
    main()
