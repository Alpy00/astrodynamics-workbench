"""Start this checkout's local services and open Trajectarium on macOS."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil
import signal
import socket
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
                return json.load(response).get("service") == "trajectarium-api"
            page = response.read(65536)
            return response.status == 200 and b"Trajectarium" in page
    except (OSError, ValueError, urllib.error.URLError):
        return False


def port_taken(port: int) -> bool:
    with socket.socket() as probe:
        probe.settimeout(1)
        return probe.connect_ex(("127.0.0.1", port)) == 0


def build_is_current(frontend: Path) -> bool:
    """True when the production build is newer than every source file of the interface."""
    build = frontend / ".next/BUILD_ID"
    if not build.exists():
        return False
    sources = [frontend / "package-lock.json", frontend / "next.config.ts"]
    for folder in ("app", "components", "lib", "public"):
        sources += (path for path in (frontend / folder).rglob("*") if path.is_file())
    return build.stat().st_mtime >= max(path.stat().st_mtime for path in sources)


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
        print("Trajectarium hazır: http://localhost:3000")
        if not args.no_open:
            subprocess.run(["open", "http://localhost:3000"], check=False)
        return 0

    if (port_taken(3000) and not healthy("http://localhost:3000")) or (
        port_taken(8000) and not healthy("http://127.0.0.1:8000/health", api=True)
    ):
        print("3000 ya da 8000 portunda başka bir program açık. Bu, uygulamanın eski sürümü olabilir.")
        print("Onu çalıştıran Terminal penceresini kapatın ve bu dosyayı yeniden açın.")
        return 1

    backend = ROOT / "backend"
    frontend = ROOT / "frontend"
    subprocess.run([uv, "sync", "--frozen"], cwd=backend, check=True)
    if not (frontend / "node_modules").exists():
        subprocess.run([npm, "ci"], cwd=frontend, check=True)
    if not build_is_current(frontend):
        print("Arayüz derleniyor. Bu yaklaşık bir dakika sürer.")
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
        print("\nTrajectarium: http://localhost:3000\nKapatmak için bu pencerede Ctrl+C.")
        if not args.no_open:
            subprocess.run(["open", "http://localhost:3000"], check=False)
        while children and all(child.poll() is None for child in children):
            time.sleep(1)
        return 0
    finally:
        stop()


if __name__ == "__main__":
    sys.exit(main())
