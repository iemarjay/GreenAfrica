import threading
from typing import Optional, Set
from pydantic import BaseModel
from fastapi import WebSocket

class RvmState(BaseModel):
    message: str = "Ready"
    points: int = 0
    last_event: Optional[str] = None
    # Voucher for the CURRENT session, minted once the recycler taps Done.
    # `last_code` keeps its old name (the kiosk reads it) but now holds the
    # hyphenated display form; `voucher_raw` is what goes in the QR/deep link.
    last_code: Optional[str] = None
    voucher_raw: Optional[str] = None

state = RvmState()
event_lock = threading.Lock()

# WebSocket client registry
ws_clients: Set[WebSocket] = set()
