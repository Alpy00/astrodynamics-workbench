"""Every example button of the laboratories must get an answer.

``page_requests.json`` comes from the pages themselves:
``node scripts/page-requests.cjs > ../backend/tests/data/page_requests.json``, run in ``frontend``.
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.main import app

STORED = Path(__file__).parent / "data/page_requests.json"
FRONTEND = Path(__file__).parents[2] / "frontend"
REQUESTS = json.loads(STORED.read_text())


def finite(value) -> bool:
    """No NaN and no infinity anywhere in an answer."""
    if isinstance(value, dict):
        return all(finite(item) for item in value.values())
    if isinstance(value, list):
        return all(finite(item) for item in value)
    return not isinstance(value, float) or abs(value) < float("inf")


@pytest.mark.parametrize(
    "request_", REQUESTS, ids=[f"{item['page']}: {item['preset']}" for item in REQUESTS]
)
def test_example_gets_an_answer(request_):
    response = TestClient(app).post(request_["path"], json=request_["body"])
    assert response.status_code == 200, response.text[:300]
    assert finite(response.json())


@pytest.mark.skipif(
    shutil.which("node") is None or not (FRONTEND / "node_modules/typescript").exists(),
    reason="needs the packages of the frontend",
)
def test_stored_examples_are_those_of_the_pages():
    found = subprocess.run(
        ["node", "scripts/page-requests.cjs"], cwd=FRONTEND, capture_output=True, check=True
    )
    assert json.loads(found.stdout) == REQUESTS
