from fastapi import APIRouter, Response, HTTPException
from fastapi.responses import StreamingResponse, FileResponse
from pydantic import BaseModel
from typing import Optional
from pathlib import Path
import io, qrcode, cv2, time, urllib.parse

WEB_DIR = Path(__file__).resolve().parent.parent / "web"

from .models import state, event_lock
from .events import register_accept, register_reject, finalise_session, reset_session
from .settings import settings
from .factory import detector

router = APIRouter()

# -------------------- Kiosk UI --------------------
@router.get("/", include_in_schema=False)
@router.get("/kiosk", include_in_schema=False)
def kiosk_page():
    """Full-screen recycler kiosk UI (served same-origin for Chromium kiosk)."""
    return FileResponse(WEB_DIR / "kiosk.html", media_type="text/html")

@router.get("/kiosk/ding.mp3", include_in_schema=False)
def kiosk_ding():
    return FileResponse(WEB_DIR / "ding.mp3", media_type="audio/mpeg")


# -------------------- Status --------------------
class StatusOut(BaseModel):
    message: str
    points: int
    last_event: Optional[str] = None
    last_code: Optional[str] = None
    voucher_raw: Optional[str] = None

@router.get("/status", response_model=StatusOut)
def get_status():
    with event_lock:
        return StatusOut(**state.model_dump())


# -------------------- Control --------------------
@router.post("/event/accept")
def accept_event():
    register_accept(source="manual")
    return {"ok": True, "points": state.points}


class VoucherOut(BaseModel):
    ok: bool
    code: Optional[str] = None        # hyphenated, for reading aloud / typing
    raw: Optional[str] = None         # unhyphenated, for the QR deep link
    points: int
    claim_url: Optional[str] = None


@router.post("/session/voucher", response_model=VoucherOut)
def issue_voucher():
    """Close out the session and mint its signed voucher.

    Idempotent until /reset — the recycler can reopen the QR without burning
    a second counter.
    """
    raw, display, points = finalise_session()
    if raw is None:
        return VoucherOut(ok=False, points=0)
    return VoucherOut(ok=True, code=display, raw=raw, points=points, claim_url=_claim_url(raw))

@router.post("/event/reject")
def reject_event():
    register_reject(source="manual")
    return {"ok": True}

def _claim_url(raw_code: str) -> str:
    """Deep link that opens WhatsApp with the claim pre-typed.

    Scanning this is the whole point: the recycler never types the code, and
    the bot receives it from a number we can already identify.
    """
    if settings.WA_BOT_NUMBER:
        text = urllib.parse.quote(f"CLAIM {raw_code}")
        return f"https://wa.me/{settings.WA_BOT_NUMBER}?text={text}"
    # No bot number provisioned — fall back to the web dashboard.
    return f"https://greenafrica.earth/dashboard?code={raw_code}"


@router.get("/qr.png")
def qr_png(code: Optional[str] = None):
    """QR for the current session's voucher.

    Mints the voucher if the kiosk asked for the QR without calling
    /session/voucher first, so the image is never a dead end.
    """
    raw = code or state.voucher_raw
    if raw is None:
        raw, _display, _points = finalise_session()
    if raw is None:
        raise HTTPException(status_code=409, detail="No bottles in this session yet")
    img = qrcode.make(_claim_url(raw))
    buf = io.BytesIO(); img.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png")

@router.post("/reset")
def reset_status():
    """Start a fresh session. Any voucher already minted stays redeemable."""
    reset_session()
    return {"ok": True, "message": "State reset", "points": state.points}
    

# -------------------- Config --------------------
class ConfigOut(BaseModel):
    ROI_CX: int; ROI_CY: int; ROI_R: int
    USE_MOG2: bool
    MOTION_PIXELS_THRESHOLD: int
    CONSEC_FRAMES_REQUIRED: int
    DETECT_COOLDOWN_S: float
    DIFF_THRESH: int
    BG_LEARN_RATE: float
    IDLE_RESET_SECONDS: float

class SetRoiIn(BaseModel):
    cx: int; cy: int; r: int

@router.get("/config", response_model=ConfigOut)
def read_config():
    return ConfigOut(
        ROI_CX=settings.ROI_CX, ROI_CY=settings.ROI_CY, ROI_R=settings.ROI_R,
        USE_MOG2=settings.USE_MOG2,
        MOTION_PIXELS_THRESHOLD=settings.MOTION_PIXELS_THRESHOLD,
        CONSEC_FRAMES_REQUIRED=settings.CONSEC_FRAMES_REQUIRED,
        DETECT_COOLDOWN_S=settings.DETECT_COOLDOWN_S,
        DIFF_THRESH=settings.DIFF_THRESH,
        BG_LEARN_RATE=settings.BG_LEARN_RATE,
        IDLE_RESET_SECONDS=settings.IDLE_RESET_SECONDS,
    )

@router.post("/config/roi", response_model=ConfigOut)
def set_roi(body: SetRoiIn):
    settings.ROI_CX = int(body.cx)
    settings.ROI_CY = int(body.cy)
    settings.ROI_R = int(body.r)
    return read_config()

@router.post("/reseed")
def reseed_background():
    ok, frame = detector.cap.read()
    if not ok:
        raise HTTPException(status_code=503, detail="Camera unavailable")
    g = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    g = cv2.GaussianBlur(g, (21, 21), 0)
    detector.bg = g.copy()
    if settings.USE_MOG2:
        detector.mog2 = cv2.createBackgroundSubtractorMOG2(
            history=200, varThreshold=16, detectShadows=False
        )
    return {"ok": True}


# -------------------- Debug / Tooling --------------------
def generate_frames():
    """Generator function for MJPEG stream"""
    while True:
        try:
            # Get latest frame from detector buffer
            frame = detector.frame_buf[-1] if detector.frame_buf else None
            if frame is None:
                # Fallback to live capture if no buffered frame
                ok, frame = detector.cap.read()
                if not ok:
                    time.sleep(0.1)
                    continue
            
            # Encode frame as JPEG
            ok, buffer = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), settings.JPEG_QUALITY])
            if not ok:
                time.sleep(0.1)
                continue
                
            # Yield frame in multipart format
            yield (b'--frame\r\n'
                   b'Content-Type: image/jpeg\r\n\r\n' + 
                   buffer.tobytes() + b'\r\n')
            
            # Control frame rate (approximately 30 FPS)
            time.sleep(0.033)
            
        except Exception as e:
            print(f"Stream error: {e}")
            time.sleep(0.1)

@router.get("/stream")
def video_stream():
    """MJPEG video stream endpoint"""
    return StreamingResponse(
        generate_frames(), 
        media_type="multipart/x-mixed-replace; boundary=frame"
    )

@router.get("/frame.jpg")
def latest_frame():
    frame = detector.frame_buf[-1] if detector.frame_buf else None
    if frame is None:
        ok, frame = detector.cap.read()
        if not ok:
            raise HTTPException(status_code=503, detail="No frame")
    ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), settings.JPEG_QUALITY])
    if not ok:
        raise HTTPException(status_code=500, detail="Encode error")
    return Response(content=buf.tobytes(), media_type="image/jpeg")

@router.get("/frame/overlay.jpg")
def overlay_preview():
    ok, frame = detector.cap.read()
    if not ok:
        raise HTTPException(status_code=503, detail="No frame")
    cv2.circle(frame, (settings.ROI_CX, settings.ROI_CY), settings.ROI_R, (0,255,0), 2)
    ok, buf = cv2.imencode(".jpg", frame, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    if not ok:
        raise HTTPException(status_code=500, detail="Encode error")
    return Response(content=buf.tobytes(), media_type="image/jpeg")

@router.get("/debug/binary.jpg")
def debug_binary():
    img = detector.debug_last_thresh
    if img is None:
        raise HTTPException(status_code=503, detail="No debug frame")
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 85])
    if not ok:
        raise HTTPException(status_code=500, detail="Encode error")
    return Response(content=buf.tobytes(), media_type="image/jpeg")
