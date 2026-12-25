"""Solve the Apollo 11 replay and store it. Run from ``backend``: uv run python ../scripts/..."""

import json
from pathlib import Path

from astrodynamics.apollo_11 import solve_flight

TARGET = Path(__file__).parents[1] / "backend/src/astrodynamics/data/apollo_11_solution.json"

if __name__ == "__main__":
    TARGET.write_text(json.dumps(solve_flight(), indent=2) + "\n")
    print(TARGET.read_text())
