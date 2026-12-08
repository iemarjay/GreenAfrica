"""Device identity and the monotonic voucher counter.

Every voucher this machine issues must carry a counter it has never used
before: the Worker rejects a repeat as a replay, so a counter that goes
backwards silently burns real rewards. There is no server to ask, so the
counter lives in a file next to the service and is the one piece of RVM state
that genuinely must survive a power cut.

Two guards against the Pi losing a write:

  * every issue fsyncs the file before the code reaches the screen, and
  * startup skips forward by COUNTER_RESERVE, so a batch of writes lost to a
    hard power cut can never hand back a counter that already went out.

Skipping wastes counter space, which is cheap: 65536 of them at ~200 sessions
a day is years, and rotating the device's counter block is a provisioning
concern, not a runtime one.
"""

from __future__ import annotations

import os
import threading
from pathlib import Path

from .voucher import MAX_COUNTER, Voucher, issue

COUNTER_RESERVE = 64

_STATE_PATH = Path(os.environ.get("RVM_STATE_DIR", Path.home() / ".greenafrica")) / "voucher_counter"


class DeviceIdentity:
    """Owns the device's key material and its counter file."""

    def __init__(self, device_id: int, device_key: bytes, state_path: Path = _STATE_PATH):
        """`device_key` is this machine's derived key, NOT the fleet root.

        Deliberate: a machine in the field is physically reachable, and a Pi
        holding the root secret would let one stolen unit forge vouchers for
        every other machine. Provisioning derives the key once and burns only
        that in - see bot/scripts/provision-device.mjs.
        """
        self.device_id = device_id
        self.state_path = state_path
        self._key = device_key
        self._lock = threading.Lock()
        self._counter = self._load_and_reserve()

    # -- counter file --------------------------------------------------

    def _load_and_reserve(self) -> int:
        try:
            current = int(self.state_path.read_text().strip())
        except (OSError, ValueError):
            current = 0
        # Assume anything up to COUNTER_RESERVE past the last durable value may
        # already have been handed out and lost.
        nxt = min(current + COUNTER_RESERVE, MAX_COUNTER)
        self._persist(nxt)
        return nxt

    def _persist(self, value: int) -> None:
        self.state_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.state_path.with_suffix(".tmp")
        with open(tmp, "w") as fh:
            fh.write(str(value))
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp, self.state_path)
        # Also fsync the directory, or the rename itself can be lost.
        dir_fd = os.open(self.state_path.parent, os.O_RDONLY)
        try:
            os.fsync(dir_fd)
        finally:
            os.close(dir_fd)

    # -- issuing -------------------------------------------------------

    def next_voucher(self, points: int) -> Voucher:
        """Advance the counter durably, then sign a voucher for `points`."""
        with self._lock:
            if self._counter >= MAX_COUNTER:
                raise RuntimeError(
                    "voucher counter exhausted for this device — reprovision with a new device_id"
                )
            self._counter += 1
            self._persist(self._counter)
            counter = self._counter
        return issue(self._key, self.device_id, counter, points)

    @property
    def counter(self) -> int:
        return self._counter
