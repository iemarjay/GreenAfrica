from fastapi import APIRouter, Response, HTTPException
from fastapi.responses import StreamingResponse, FileResponse
from pydantic import BaseModel
from typing import Optional
from pathlib import Path
import io, qrcode, cv2, time

WEB_DIR = Path(__file__).resolve().parent.parent / "web"

from .models import state, event_lock
from .events import register_accept, register_reject
from .settings import settings
from .factory import detector
from .capture import capture
from .classifier import classifier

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

@router.get("/collect", include_in_schema=False)
def collect_page():
    """Labeled data-collection tool (present-then-drop): present item, tag it, bank frames."""
    return FileResponse(WEB_DIR / "collect.html", media_type="text/html")


# -------------------- Status --------------------
class StatusOut(BaseModel):
    message: str
    points: int
    last_event: Optional[str] = None
    last_code: Optional[str] = None

@router.get("/status", response_model=StatusOut)
def get_status():
    with event_lock:
        return StatusOut(**state.model_dump())


# -------------------- Control --------------------
@router.post("/event/accept")
def accept_event():
    register_accept(source="manual")
    return {"ok": True, "code": state.last_code, "points": state.points}

@router.post("/event/reject")
def reject_event():
    register_reject(source="manual")
    return {"ok": True}

@router.get("/qr.png")
def qr_png(code: Optional[str] = None):
    code = code or state.last_code or "NO-CODE"
    points = state.points or 0
    img = qrcode.make(f"http://greenafrica.earth/dashboard?code={code}&points={points}")
    buf = io.BytesIO(); img.save(buf, format="PNG")
    return Response(content=buf.getvalue(), media_type="image/png")

@router.post("/reset")
def reset_status():
    """Reset points, message, and last event/code back to initial state."""
    with event_lock:
        state.points = 0
        state.message = "Ready"
        state.last_event = None
        state.last_code = None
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

# -------------------- Interim ML gate --------------------
class ClassifierCfgIn(BaseModel):
    enabled: Optional[bool] = None
    conf: Optional[float] = None

@router.get("/classify/status")
def classify_status():
    """Gate state + last decision — handy for tuning while dropping items."""
    return classifier.status()

@router.post("/classify/config")
def classify_config(body: ClassifierCfgIn):
    """Toggle the gate or adjust the confidence threshold live (no redeploy)."""
    if body.enabled is not None:
        settings.CLASSIFIER_ENABLED = body.enabled
    if body.conf is not None:
        settings.CLASSIFIER_CONF = float(body.conf)
    return classifier.status()


# -------------------- Data capture (ML phase) --------------------
class CaptureCfgIn(BaseModel):
    enabled: bool

@router.get("/capture/stats")
def capture_stats():
    """Dataset progress: total samples, how many labeled, breakdown, recent records."""
    return capture.stats()

@router.post("/capture/config")
def capture_config(body: CaptureCfgIn):
    settings.CAPTURE_ENABLED = body.enabled
    return {"enabled": settings.CAPTURE_ENABLED}

# -------------------- Labeled collection (present-then-drop) --------------------
@router.get("/collect/counts")
def collect_counts():
    """Per-label training-image counts, for the collection UI progress bars."""
    return {"counts": capture.label_counts()}

@router.post("/collect/shot")
def collect_shot(label: str, burst: int = 3):
    """Grab `burst` CLEAN frames and save them under the given label.

    Presents-then-drop data collection: the operator holds the item to the
    camera and taps its category; we bank a short burst so the set gets a
    little natural variation (hand jitter, slight angle) per press.
    """
    burst = max(1, min(int(burst), 10))
    saved = []
    for i in range(burst):
        frame = detector.clean_buf[-1] if detector.clean_buf else None
        if frame is None:
            raise HTTPException(status_code=503, detail="No frame available")
        rel = capture.save_shot(frame, label)
        if rel:
            saved.append(rel)
        if i < burst - 1:
            time.sleep(0.15)  # let the detector loop refresh the clean frame
    return {"ok": True, "label": label, "saved": len(saved), "counts": capture.label_counts()}

@router.get("/capture/image/{name:path}", include_in_schema=False)
def capture_image(name: str):
    """Serve a captured image for review — restricted to the capture root."""
    base = capture.root
    target = (base / name).resolve()
    if base != target and base not in target.parents:
        raise HTTPException(status_code=403, detail="Forbidden")
    if not target.is_file():
        raise HTTPException(status_code=404, detail="Not found")
    return FileResponse(target)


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
