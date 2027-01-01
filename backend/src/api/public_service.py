"""Fair use of a small public server: a time allowance, a queue and remembered answers.

Only the web version uses this (``PUBLIC_SERVICE=1``). The desktop application and a local server
have one user and need none of it. Visitor addresses stay in memory and are never logged.
"""

import asyncio
import hashlib
import ipaddress
import json
import math
import time
from collections import Counter, OrderedDict
from dataclasses import dataclass

# These answers depend on the moment they are asked for, so they are never reused.
CHANGING = frozenset({"/api/v1/ground-tracks/passes"})


@dataclass(frozen=True)
class Limits:
    """Times in seconds, sizes in bytes. Sized for one processor and 512 MB of memory."""

    running: int = 2
    waiting: int = 16
    # Of these, so many may belong to one visitor. A class behind one address shares them.
    waiting_each: int = 6
    longest_wait_s: float = 45
    # A visitor may use this much calculation at once, and earns this share of the time back.
    # Opening every module once takes about 90 s on a small shared processor.
    burst_s: float = 120
    earned_per_s: float = 0.25
    least_charge_s: float = 0.02
    largest_request: int = 100_000
    remembered: int = 24_000_000
    visitors: int = 5000


class Allowances:
    """Calculation time each visitor has left. It can go below zero by one calculation."""

    def __init__(self, limits: Limits, clock=time.monotonic) -> None:
        self._limits, self._clock = limits, clock
        self._visitors: OrderedDict[str, tuple[float, float]] = OrderedDict()

    def left_s(self, visitor: str) -> float:
        left, seen = self._visitors.get(visitor, (self._limits.burst_s, self._clock()))
        earned = (self._clock() - seen) * self._limits.earned_per_s
        return min(self._limits.burst_s, left + earned)

    def spend(self, visitor: str, seconds: float) -> None:
        left = self.left_s(visitor) - max(seconds, self._limits.least_charge_s)
        self._visitors[visitor] = (left, self._clock())
        self._visitors.move_to_end(visitor)
        while len(self._visitors) > self._limits.visitors:
            self._visitors.popitem(last=False)

    def pause_s(self, visitor: str) -> int:
        """Whole seconds until the visitor may calculate again, zero when they may now."""
        left = self.left_s(visitor)
        return 0 if left > 0 else math.floor(-left / self._limits.earned_per_s) + 1


class SharedClock:
    """Time of one processor, divided equally among the calculations that run together."""

    def __init__(self, clock=time.monotonic) -> None:
        self._clock, self._running, self._share_s, self._seen = clock, 0, 0.0, clock()

    def _advance(self) -> None:
        now = self._clock()
        self._share_s += (now - self._seen) / max(self._running, 1)
        self._seen = now

    def start(self) -> float:
        self._advance()
        self._running += 1
        return self._share_s

    def stop(self, began: float) -> float:
        """Seconds of calculation since ``start`` returned ``began``."""
        self._advance()
        self._running -= 1
        return self._share_s - began


class Answers:
    """The most recently used answers, up to a total size. Equal requests have equal answers."""

    def __init__(self, largest_total: int) -> None:
        self._largest_total, self._total = largest_total, 0
        self._answers: OrderedDict[bytes, bytes] = OrderedDict()

    def get(self, key: bytes | None) -> bytes | None:
        if key is None or key not in self._answers:
            return None
        self._answers.move_to_end(key)
        return self._answers[key]

    def keep(self, key: bytes | None, answer: bytes) -> None:
        if key is None or key in self._answers or len(answer) > self._largest_total // 8:
            return
        self._answers[key] = answer
        self._total += len(answer)
        while self._total > self._largest_total:
            self._total -= len(self._answers.popitem(last=False)[1])


def visitor_of(scope, header: str) -> str:
    """Address the hosting service reports. One IPv6 connection owns a whole /64 network."""
    client = scope.get("client")
    reported = dict(scope["headers"]).get(header.lower().encode(), b"").decode("latin-1")
    address = reported.strip() or (client[0] if client else "unknown")
    try:
        parsed = ipaddress.ip_address(address)
    except ValueError:
        return address[:64]
    if parsed.version == 6:
        return str(ipaddress.ip_network((parsed, 64), strict=False))
    return str(parsed)


async def _read(receive, largest: int) -> bytes | None:
    """The request body, or None when it is too large or the visitor has left."""
    parts, size = [], 0
    while True:
        message = await receive()
        if message["type"] == "http.disconnect":
            return None
        parts.append(message.get("body", b""))
        size += len(parts[-1])
        if size > largest:
            return None
        if not message.get("more_body"):
            return b"".join(parts)


async def _answer(send, status: int, body: bytes, extra: tuple = ()) -> None:
    headers = [
        (b"content-type", b"application/json"),
        (b"content-length", str(len(body)).encode()),
        *extra,
    ]
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": body})


async def _refuse(send, status: int, detail: str, retry_s: int | None = None) -> None:
    extra = ((b"retry-after", str(retry_s).encode()),) if retry_s else ()
    await _answer(send, status, json.dumps({"detail": detail}).encode(), extra)


class PublicService:
    """ASGI middleware around the calculations. Everything except POST passes untouched."""

    def __init__(self, app, limits: Limits | None = None, address_header: str = "x-real-ip"):
        self.app, self.limits = app, limits or Limits()
        self.address_header = address_header
        self.allowances = Allowances(self.limits)
        self.answers = Answers(self.limits.remembered)
        self._slots = asyncio.Semaphore(self.limits.running)
        self._waiting: Counter[str] = Counter()
        self._clock = SharedClock()

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return
        body = await _read(receive, self.limits.largest_request)
        if body is None:
            await _refuse(send, 413, "This request is too large for the web version.")
            return
        path = scope["path"]
        key = None
        if path not in CHANGING:
            key = hashlib.sha256(path.encode() + b"\0" + body).digest()
        visitor = visitor_of(scope, self.address_header)
        if await self._settle(send, key, visitor):
            return
        if self._waiting[visitor] >= self.limits.waiting_each:
            await _refuse(
                send,
                429,
                "Too many of your calculations are waiting already. Try again in a moment.",
                10,
            )
            return
        if not await self._take_slot(visitor):
            await _refuse(
                send,
                503,
                "Many people are calculating right now. Try again in a moment.",
                10,
            )
            return
        try:
            # The answer may have arrived, or the allowance ended, while this request waited.
            if await self._settle(send, key, visitor):
                return
            status, headers, answer = await self._calculate(scope, receive, body, visitor)
        finally:
            self._slots.release()
        if status == 200:
            self.answers.keep(key, answer)
        await send({"type": "http.response.start", "status": status, "headers": headers})
        await send({"type": "http.response.body", "body": answer})

    async def _settle(self, send, key: bytes | None, visitor: str) -> bool:
        """Reply without calculating, from a remembered answer or because of the allowance."""
        known = self.answers.get(key)
        pause = self.allowances.pause_s(visitor)
        # It costs almost nothing, so it is refused only to a visitor who is far behind.
        if known is not None and self.allowances.left_s(visitor) > -self.limits.burst_s:
            self.allowances.spend(visitor, 0)
            await _answer(send, 200, known)
            return True
        if pause:
            await _refuse(
                send,
                429,
                "You have used your share of this small server for now. Try again in "
                f"{pause} seconds. The desktop application has no such limit.",
                pause,
            )
            return True
        return False

    async def _take_slot(self, visitor: str) -> bool:
        if self._waiting.total() >= self.limits.waiting:
            return False
        self._waiting[visitor] += 1
        try:
            await asyncio.wait_for(self._slots.acquire(), self.limits.longest_wait_s)
        except TimeoutError:
            return False
        finally:
            self._waiting[visitor] -= 1
            if not self._waiting[visitor]:
                del self._waiting[visitor]
        return True

    async def _calculate(self, scope, receive, body: bytes, visitor: str):
        """Run one calculation, collect its answer and charge the visitor for the time."""
        sent = False
        start: dict = {}
        parts: list[bytes] = []

        async def replay():
            nonlocal sent
            if sent:
                return await receive()
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        async def collect(message) -> None:
            if message["type"] == "http.response.start":
                start.update(message)
            elif message["type"] == "http.response.body":
                parts.append(message.get("body", b""))

        began = self._clock.start()
        try:
            await self.app(scope, replay, collect)
        finally:
            self.allowances.spend(visitor, self._clock.stop(began))
        return start["status"], start.get("headers", []), b"".join(parts)
