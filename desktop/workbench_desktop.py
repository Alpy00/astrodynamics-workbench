"""Open the exported interface and its scientific API in one native window."""

import ctypes
import os
import socket
import subprocess
import sys
import time
import traceback
from concurrent.futures import Future
from contextlib import contextmanager, redirect_stderr, redirect_stdout
from pathlib import Path
from threading import Thread

TITLE = "Trajectarium"


@contextmanager
def local_service(web_root):
    import uvicorn
    from astropy.utils.data import conf
    from starlette.middleware.trustedhost import TrustedHostMiddleware
    from starlette.staticfiles import StaticFiles

    from api.main import app

    app.mount("/", StaticFiles(directory=web_root, html=True), name="desktop-ui")
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1"])
    config = uvicorn.Config(app, log_config=None, access_log=False, timeout_graceful_shutdown=3)
    server = uvicorn.Server(config)
    with socket.socket() as sock, conf.set_temp("allow_internet", False):
        sock.bind(("127.0.0.1", 0))
        thread = Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            deadline = time.monotonic() + 30
            while not server.started:
                if not thread.is_alive() or time.monotonic() > deadline:
                    raise RuntimeError("The local calculation service could not start.")
                time.sleep(0.05)
            yield f"http://127.0.0.1:{sock.getsockname()[1]}"
        finally:
            server.should_exit = True
            thread.join(timeout=5)


def follow(window, selector):
    """Click a link of the interface once it is on the page."""
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        if window.evaluate_js(
            f"(link => link ? (link.click(), true) : false)(document.querySelector('{selector}'))"
        ):
            return
        time.sleep(0.2)
    raise RuntimeError(f"The interface has no link for {selector}.")


def check_requirements(window):
    """The ready mission over Istanbul must meet its four requirements without internet."""
    deadline = time.monotonic() + 35
    while time.monotonic() < deadline:
        states = window.evaluate_js("""
            Array.from(document.querySelectorAll(".requirements td")).map(el => el.dataset.state)
        """)
        if states and "old" not in states:
            if states != ["met"] * 4:
                raise RuntimeError(f"Unexpected results of the ready mission: {states}")
            return
        time.sleep(0.2)
    raise RuntimeError("Mission Builder did not judge the ready mission.")


def check_mission(window):
    """Open the exported builder, verify the Mars 2033 response and scrub to arrival."""
    follow(window, 'header a[href^="/tools"]')
    # The page also links to the Mars challenge, which opens another mission.
    follow(window, 'main a[href^="/mission-builder"]:not([href*="?"])')
    check_requirements(window)
    follow(window, 'button[data-mission="mars"]')
    deadline = time.monotonic() + 35
    while time.monotonic() < deadline:
        value = window.evaluate_js("""
            document.querySelector('[data-arrival="2034-02-01"][data-fit="true"]')
                ? document.querySelector('[data-c3]')?.dataset.c3 : null
        """)
        if value:
            if abs(float(value) - 7.975176) > 0.0001:
                raise RuntimeError(f"Unexpected Mars 2033 departure C3: {value}")
            window.evaluate_js("""document.querySelector('[data-phase="2"]').click()""")
            break
        time.sleep(0.2)
    else:
        raise RuntimeError("Mission Builder did not render the Mars 2033 calculation.")
    for _ in range(25):
        if window.evaluate_js("document.querySelector('main time')?.dateTime") == (
            "2034-02-01T00:00:00Z"
        ):
            break
        time.sleep(0.2)
    else:
        raise RuntimeError("Mission Timeline did not reach the selected arrival.")
    window.evaluate_js("document.querySelector('[data-compare]').click()")
    deadline = time.monotonic() + 40
    while time.monotonic() < deadline:
        value = window.evaluate_js(
            "document.querySelector('[data-cruise-gap]')?.dataset.cruiseGap ?? ''"
        )
        if value:
            if abs(float(value) - 8178205) > 20:
                raise RuntimeError(f"Unexpected N-body separation: {value}")
            return
        time.sleep(0.2)
    raise RuntimeError("N-body comparison did not render in the native window.")


def check_window(window, completed):
    """Check the default example after React fetches and renders the scientific result."""
    try:
        if not window.events.loaded.wait(50):
            raise RuntimeError("The native window did not load the home page.")
        if TITLE not in window.evaluate_js("document.title"):
            raise RuntimeError("Unexpected home page title.")
        follow(window, 'main a[href^="/tools/orbital-elements"]')
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            value = window.evaluate_js("""
                Array.from(document.querySelectorAll(".coe-summary > div"))
                    .find(el => el.querySelector("span").textContent === "Eccentricity")
                    ?.querySelector("strong").textContent ?? "";
            """)
            if value:
                if abs(float(value.replace(",", ".")) - 0.110454) > 0.000001:
                    raise RuntimeError(f"Unexpected example eccentricity: {value}")
                check_mission(window)
                completed.set_result(True)
                return
            time.sleep(0.2)
        raise RuntimeError("The native window did not render the default orbital calculation.")
    except Exception as exc:
        completed.set_exception(exc)
    finally:
        window.destroy()


def unblock_assemblies(packages):
    """Remove the Windows download mark from the .NET assemblies the window loads.

    Windows tags files extracted from a downloaded ZIP with a Zone.Identifier stream. .NET then
    refuses to load the pywebview and pythonnet assemblies, so the window cannot open. Deleting
    the stream is what Properties → Unblock does; files without it are left alone.
    """
    removed = 0
    for package in ("webview", "pythonnet", "clr_loader"):
        for path in (packages / package).rglob("*.dll"):
            try:
                os.remove(f"{path}:Zone.Identifier")
                removed += 1
            except OSError:
                pass
    return removed


def open_workbench():
    if sys.platform == "win32":
        removed = unblock_assemblies(Path(__file__).resolve().parent)
        if removed:
            print(f"Removed the download mark from {removed} assemblies.")

    import webview

    # A saved mission is a download. Without this the window ignores the click.
    webview.settings["ALLOW_DOWNLOADS"] = True
    resources = Path(sys.base_prefix).parent
    with local_service(resources / "web") as origin:
        window = webview.create_window(
            TITLE, origin, width=1280, height=840, min_size=(720, 480), background_color="#0a0d16"
        )
        gui = "edgechromium" if sys.platform == "win32" else "cocoa"
        if "--smoke-test" in sys.argv:
            completed = Future()
            webview.start(check_window, args=(window, completed), gui=gui)
            completed.result(timeout=1)
        else:
            webview.start(gui=gui)


def main():
    # pythonw has no console. Keep startup errors readable when launched from Explorer or Finder.
    log_dir = (
        Path(os.environ["LOCALAPPDATA"]) / TITLE
        if sys.platform == "win32"
        else Path.home() / "Library" / "Logs" / TITLE
    )
    log_dir.mkdir(parents=True, exist_ok=True)
    log_path = log_dir / "desktop.log"
    with (
        log_path.open("w", encoding="utf-8", buffering=1) as log,
        redirect_stdout(log),
        redirect_stderr(log),
    ):
        try:
            open_workbench()
        except Exception:
            traceback.print_exc()
            if "--smoke-test" not in sys.argv:
                message = f"Could not open {TITLE}. See {log_path} for details."
                if sys.platform == "win32":
                    ctypes.windll.user32.MessageBoxW(0, message, TITLE, 16)
                else:
                    subprocess.run(
                        [
                            "osascript",
                            "-e",
                            "on run argv\n display alert (item 1 of argv) "
                            "message (item 2 of argv) as critical\nend run",
                            TITLE,
                            message,
                        ],
                        check=False,
                    )
            return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
