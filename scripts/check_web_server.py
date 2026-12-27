"""Check a running web version of the calculation server, as many visitors at once would use it.

Usage: python3 scripts/check_web_server.py https://address-of-the-server https://address-of-the-site
Needs only the Python standard library. Takes about a minute.
"""

import json
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

MARS = "/api/v1/missions/earth-mars/search"
TRANSFER = "/api/v1/lunar-transfer/design"
GALLERY = "/api/v1/orbit-gallery/explore"


def ask(server: str, site: str, path: str, body: dict | None = None):
    """Status, answer and seconds of one request."""
    data = None if body is None else json.dumps(body).encode()
    headers = {"Content-Type": "application/json", "Origin": site}
    began = time.monotonic()
    try:
        request = urllib.request.Request(server + path, data, headers)
        with urllib.request.urlopen(request, timeout=120) as reply:
            status, answer, allowed = reply.status, reply.read(), reply.headers
    except urllib.error.HTTPError as error:
        status, answer, allowed = error.code, error.read(), error.headers
    if body is not None and allowed.get("access-control-allow-origin") != site:
        raise SystemExit(f"{path}: the site {site} may not read this answer ({status}).")
    return status, json.loads(answer), time.monotonic() - began


def wait_until_ready(server: str, site: str) -> None:
    began = time.monotonic()
    while time.monotonic() - began < 60:
        try:
            if ask(server, site, "/health")[0] == 200:
                print(f"Ready after {time.monotonic() - began:.1f} s")
                return
        except (OSError, ValueError):
            pass
        time.sleep(0.5)
    raise SystemExit("The server did not start within a minute.")


def mars(start_day: int) -> dict:
    return {
        "departure_start_date": f"2033-01-{start_day:02d}",
        "departure_end_date": "2033-12-31",
        "minimum_tof_days": 150,
        "maximum_tof_days": 400,
        "departure_step_days": 5,
        "tof_step_days": 5,
    }


def main(server: str, site: str) -> None:
    server = server.rstrip("/")
    wait_until_ready(server, site)
    status, answer, seconds = ask(server, site, MARS, mars(1))
    if status != 200 or not answer["best_candidate"]:
        raise SystemExit(f"The Mars search failed ({status}).")
    print(f"Mars search {seconds:.1f} s")
    status, _, seconds = ask(server, site, MARS, mars(1))
    if status != 200 or seconds > 3:
        raise SystemExit(f"The remembered answer took {seconds:.1f} s ({status}).")
    print(f"The same search again {seconds:.2f} s")

    jobs = [(MARS, mars(day)) for day in range(2, 6)]
    jobs += [(TRANSFER, {}), (GALLERY, {})] * 2
    began = time.monotonic()
    with ThreadPoolExecutor(len(jobs) + 1) as pool:
        replies = [pool.submit(ask, server, site, *job) for job in jobs]
        time.sleep(1)
        health = pool.submit(ask, server, site, "/health").result()
        statuses = sorted(reply.result()[0] for reply in replies)
    # From one address, so the allowance may end before the last ones.
    if health[0] != 200 or not set(statuses) <= {200, 429} or statuses.count(200) < 4:
        raise SystemExit(f"Together: {statuses}, health {health[0]}.")
    print(f"{len(jobs)} together {time.monotonic() - began:.1f} s: {statuses}")
    if ask(server, site, "/health")[0] != 200:
        raise SystemExit("The server stopped answering.")
    print("The web version works.")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
