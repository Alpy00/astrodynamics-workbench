"""Extract the release archive to a fresh path and exercise its real GUI launcher."""

import os
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path


def main(archive):
    name = "Astrodynamics Workbench"
    with tempfile.TemporaryDirectory(prefix="Workbench release test ") as temp:
        destination = Path(temp)
        if sys.platform == "darwin":
            subprocess.run(["ditto", "-x", "-k", archive, destination], check=True)
            app = destination / f"{name}.app/Contents"
            command = app / "MacOS/Workbench"
            resources = app / "Resources"
            log = Path.home() / "Library/Logs" / name / "desktop.log"
        elif sys.platform == "win32":
            with zipfile.ZipFile(archive) as bundle:
                bundle.extractall(destination)
            resources = destination / name
            command = resources / f"{name}.exe"
            log = Path(os.environ["LOCALAPPDATA"]) / name / "desktop.log"
        else:
            raise SystemExit("Run this check on the operating system targeted by the archive.")

        if len(list((resources / "web/tools").glob("*/index.html"))) != 13:
            raise RuntimeError("The archive must contain all thirteen laboratory pages.")
        if not (resources / "web/mission-builder/index.html").is_file():
            raise RuntimeError("The archive must contain Mission Builder.")
        try:
            subprocess.run([command, "--smoke-test"], cwd=destination, check=True, timeout=210)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if log.is_file():
                print(log.read_text(encoding="utf-8", errors="replace"), file=sys.stderr)
            raise


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve())
