"""Start this checkout's local services and open the workbench on macOS."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]


def healthy(url: str, *, api: bool = False) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=2) as response:
            if api:
                return json.load(response).get("service") == "astrodynamics-workbench-api"
            return response.status == 200 and b"Astrodynamics" in response.read(65536)
    except (OSError, ValueError, urllib.error.URLError):
        return False


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-open", action="store_true")
    args = parser.parse_args()
    uv = shutil.which("uv") or str(Path.home() / ".local/bin/uv")
    npm = shutil.which("npm")
    node = shutil.which("node")
    if not Path(uv).is_file() or not npm or not node:
        print("Node.js ve uv gerekli. Kurulum ayrıntıları README.md dosyasında.")
        return 1
    if healthy("http://localhost:3000") and healthy("http://127.0.0.1:8000/health", api=True):
        print("Astrodynamics Workbench hazır: http://localhost:3000")
        if not args.no_open:
            subprocess.run(["open", "http://localhost:3000"], check=False)
        return 0

    backend = ROOT / "backend"
    frontend = ROOT / "frontend"
    subprocess.run([uv, "sync", "--frozen"], cwd=backend, check=True)
    if not (frontend / "node_modules").exists():
        subprocess.run([npm, "ci"], cwd=frontend, check=True)
    if not (frontend / ".next/BUILD_ID").exists():
        subprocess.run([npm, "run", "build"], cwd=frontend, check=True)
    standalone = frontend / ".next/standalone"
    shutil.copytree(frontend / "public", standalone / "public", dirs_exist_ok=True)
    shutil.copytree(frontend / ".next/static", standalone / ".next/static", dirs_exist_ok=True)
    children: list[subprocess.Popen] = []

    def stop(*_args):
        for child in children:
            if child.poll() is None:
                os.killpg(child.pid, signal.SIGTERM)

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    try:
        if not healthy("http://127.0.0.1:8000/health", api=True):
            children.append(subprocess.Popen(
                [uv, "run", "uvicorn", "api.main:app", "--host", "127.0.0.1", "--port", "8000"],
                cwd=backend, start_new_session=True,
            ))
        if not healthy("http://localhost:3000"):
            children.append(subprocess.Popen(
                [node, str(standalone / "server.js")],
                cwd=standalone, start_new_session=True,
                env={**os.environ, "HOSTNAME": "127.0.0.1", "PORT": "3000"},
            ))
        for _ in range(90):
            if any(child.poll() is not None for child in children):
                print("Bir hizmet başlatılamadı. Yukarıdaki hata ayrıntılarını kontrol edin.")
                return 1
            if healthy("http://localhost:3000") and healthy("http://127.0.0.1:8000/health", api=True):
                break
            time.sleep(1)
        else:
            print("Başlatma zaman aşımına uğradı.")
            return 1
        print("\nAstrodynamics Workbench: http://localhost:3000\nKapatmak için bu pencerede Ctrl+C.")
        if not args.no_open:
            subprocess.run(["open", "http://localhost:3000"], check=False)
        while children and all(child.poll() is None for child in children):
            time.sleep(1)
        return 0
    finally:
        stop()


if __name__ == "__main__":
    sys.exit(main())
