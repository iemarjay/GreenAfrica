import time, asyncio
from .models import state, event_lock, ws_clients
from .factory import device
from .voucher import MAX_POINTS

async def _broadcast(payload: dict):
    dead = []
    for ws in list(ws_clients):
        try:
            await ws.send_json(payload)
        except Exception:
            dead.append(ws)
    for ws in dead:
        ws_clients.discard(ws)

def register_accept(source: str = "auto"):
    """Count a bottle into the current session.

    Deliberately does NOT mint a voucher. A voucher encodes the session total,
    so minting one per bottle would let a three-bottle session redeem three
    codes worth 1 + 2 + 3 points. Minting happens once, at finalise().
    """
    with event_lock:
        # A bottle arriving after the session was closed out starts a fresh one;
        # recyclers walk away without tapping Reset all the time.
        if state.voucher_raw is not None:
            state.points = 0
            state.last_code = None
            state.voucher_raw = None
        state.points = min(state.points + 1, MAX_POINTS)
        state.message = "Bottle accepted"
        state.last_event = time.strftime('%H:%M:%S')
        points = state.points
    asyncio.run(_broadcast({"type": "accept", "points": points, "source": source}))

def register_reject(source: str = "auto"):
    with event_lock:
        state.message = "Rejected"
        state.last_event = time.strftime('%H:%M:%S')
    asyncio.run(_broadcast({"type": "reject", "source": source}))

def finalise_session():
    """Mint (once) the signed voucher for this session and return it.

    Idempotent until reset: tapping Done, dismissing, and tapping Done again
    must not burn a second counter or hand out a second redeemable code.
    """
    with event_lock:
        if state.voucher_raw is not None:
            return state.voucher_raw, state.last_code, state.points
        points = state.points

    if points <= 0:
        return None, None, 0

    # Outside the lock: signing touches the fsync'd counter file.
    voucher = device.next_voucher(points)

    with event_lock:
        state.voucher_raw = voucher.code
        state.last_code = voucher.display
        state.message = "Reward ready"
    return voucher.code, voucher.display, points

def reset_session():
    with event_lock:
        state.points = 0
        state.message = "Ready"
        state.last_event = None
        state.last_code = None
        state.voucher_raw = None
