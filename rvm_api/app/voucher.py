"""Offline reward vouchers.

The RVM has no uplink. A code it prints must therefore carry its own proof —
the Worker that redeems it has never seen the machine and cannot look the code
up anywhere. So a voucher is a self-contained, HMAC-signed claim:

    [ ver:4 | device:12 | counter:16 | points:6 | day:12 ][ tag:30 ]
    \___________________ payload, 50 bits ____________/

serialised big-endian into 80 bits and rendered as 16 Crockford base32
characters, hyphenated into groups of four (`A1B2-C3D4-E5F6-G7H8`).

The tag is HMAC-SHA256 over a canonical 8-byte encoding of the payload, keyed
by a per-device secret derived from a root secret that only this machine and
the Worker hold. 30 bits of tag is ~1.07e9 guesses; paired with the Worker's
per-sender rate limiting that is far out of reach, and it keeps the code short
enough to read off a 4" panel and type by hand.

Replay is *not* handled here — it can't be, offline. The (device, counter) pair
is unique per voucher and the Worker enforces single redemption on it.
"""

from __future__ import annotations

import hmac
import hashlib
import time
from dataclasses import dataclass

VERSION = 1

# Field widths, most-significant first. Must match bot/src/voucher.ts.
VER_BITS = 4
DEVICE_BITS = 12
COUNTER_BITS = 16
POINTS_BITS = 6
DAY_BITS = 12
TAG_BITS = 30

PAYLOAD_BITS = VER_BITS + DEVICE_BITS + COUNTER_BITS + POINTS_BITS + DAY_BITS  # 50
TOTAL_BITS = PAYLOAD_BITS + TAG_BITS  # 80
CODE_LEN = TOTAL_BITS // 5  # 16 base32 chars

MAX_DEVICE = (1 << DEVICE_BITS) - 1
MAX_COUNTER = (1 << COUNTER_BITS) - 1
MAX_POINTS = (1 << POINTS_BITS) - 1
MAX_DAY = (1 << DAY_BITS) - 1

# 2026-01-01T00:00:00Z. Day numbers are relative to this so 12 bits buys ~11 years.
EPOCH_SECONDS = 1767225600
SECONDS_PER_DAY = 86400

# Crockford base32 — no I, L, O or U, so nothing collides with 1/0 on a small screen.
ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

_KEY_LABEL = b"greenafrica-rvm-device-v1:"


def derive_device_key(root_secret: bytes, device_id: int) -> bytes:
    """Per-device key from the fleet root secret.

    Lets the Worker hold one secret instead of a table of 4096, and lets a
    device be provisioned without a round trip to anything.
    """
    return hmac.new(root_secret, _KEY_LABEL + str(device_id).encode(), hashlib.sha256).digest()


def _payload_bytes(version: int, device_id: int, counter: int, points: int, day: int) -> bytes:
    """Canonical, byte-aligned payload encoding — what the tag actually signs.

    Deliberately not the packed bit layout: byte fields are unambiguous to
    reproduce in another language, and the tag is what security rests on.
    """
    return (
        bytes([version & 0xFF])
        + device_id.to_bytes(2, "big")
        + counter.to_bytes(2, "big")
        + bytes([points & 0xFF])
        + day.to_bytes(2, "big")
    )


def _tag(key: bytes, version: int, device_id: int, counter: int, points: int, day: int) -> int:
    digest = hmac.new(key, _payload_bytes(version, device_id, counter, points, day), hashlib.sha256).digest()
    # Top TAG_BITS of the digest, big-endian.
    return int.from_bytes(digest[:4], "big") >> (32 - TAG_BITS)


def _b32_encode(value: int) -> str:
    chars = []
    for shift in range(TOTAL_BITS - 5, -1, -5):
        chars.append(ALPHABET[(value >> shift) & 0x1F])
    return "".join(chars)


def current_day(now: float | None = None) -> int:
    """Days since the voucher epoch, clamped into the field width."""
    now = time.time() if now is None else now
    day = int((now - EPOCH_SECONDS) // SECONDS_PER_DAY)
    return max(0, min(day, MAX_DAY))


def format_code(code: str) -> str:
    """Group into fours for display: A1B2-C3D4-E5F6-G7H8."""
    return "-".join(code[i:i + 4] for i in range(0, len(code), 4))


@dataclass(frozen=True)
class Voucher:
    device_id: int
    counter: int
    points: int
    day: int
    code: str          # 16 chars, no separators — what goes in the QR

    @property
    def display(self) -> str:
        return format_code(self.code)


def issue(device_key: bytes, device_id: int, counter: int, points: int, day: int | None = None) -> Voucher:
    """Mint a signed voucher. Pure — the caller owns counter persistence."""
    if not 0 <= device_id <= MAX_DEVICE:
        raise ValueError(f"device_id out of range 0..{MAX_DEVICE}: {device_id}")
    if not 0 <= counter <= MAX_COUNTER:
        raise ValueError(f"counter out of range 0..{MAX_COUNTER}: {counter}")
    if not 0 <= points <= MAX_POINTS:
        raise ValueError(f"points out of range 0..{MAX_POINTS}: {points}")

    day = current_day() if day is None else day
    tag = _tag(device_key, VERSION, device_id, counter, points, day)

    value = VERSION
    for field, bits in ((device_id, DEVICE_BITS), (counter, COUNTER_BITS),
                        (points, POINTS_BITS), (day, DAY_BITS), (tag, TAG_BITS)):
        value = (value << bits) | field

    return Voucher(device_id=device_id, counter=counter, points=points, day=day, code=_b32_encode(value))
