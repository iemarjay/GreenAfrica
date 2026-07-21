from pydantic import BaseModel

class Settings(BaseModel):
    # Camera
    CAM_INDEX: int = 0
    FRAME_W: int = 640
    FRAME_H: int = 480

    # Camera image controls, applied via v4l2-ctl on open (OpenCV's CAP_PROP_*
    # exposure/WB mappings are unreliable on UVC). Without these the A4Tech cam
    # boots to a ~50us exposure with white balance off — near-black, blue-cast
    # frames that no classifier can use.
    # We use AUTO exposure: a fast manual shutter (to freeze a falling item) made
    # the frame flat, desaturated and low-contrast — measurably WORSE for the
    # classifier than a proper auto exposure. The item is meant to be classified
    # while presented/held still (present-then-drop), so motion blur isn't the
    # constraint; image quality is. Auto gives a sharp, full-colour frame.
    CAM_V4L2_CONTROLS: dict = {
        "auto_exposure": 3,             # 3 = auto (aperture priority)
        "white_balance_automatic": 1,   # auto WB (kills the blue cast)
        "gain": 32,
        "brightness": 0,
        "power_line_frequency": 1,      # 50 Hz — match mains to avoid flicker
    }

    # ROI (entry hole)
    ROI_CX: int = 310
    ROI_CY: int = 190
    ROI_R: int = 55

    # Detection thresholds
    USE_MOG2: bool = True
    MOTION_PIXELS_THRESHOLD: int = 1500
    CONSEC_FRAMES_REQUIRED: int = 5
    DETECT_COOLDOWN_S: float = 2.5

    # Absdiff background path
    DIFF_THRESH: int = 15
    BG_LEARN_RATE: float = 0.005
    IDLE_RESET_SECONDS: float = 10.0

    # JPEG quality for tooling images
    JPEG_QUALITY: int = 80

    # --- Interim ML accept-gate (pretrained bottle/plastic detector) ---
    # Rough stopgap so the machine stops rewarding hands/books on pure motion,
    # until the trained PET classifier replaces it. On-device, fail-open.
    CLASSIFIER_ENABLED: bool = True
    CLASSIFIER_MODEL: str = "yolov8n.pt"          # COCO; cached in the service dir
    CLASSIFIER_ACCEPT_CLASSES: list = ["bottle", "cup", "wine glass"]
    CLASSIFIER_CONF: float = 0.25
    # Full frame (not a zoomed crop) → object is smaller in-frame, so run at a
    # higher imgsz for recall. Still ~1 inference per trigger, so FPS is moot.
    CLASSIFIER_IMGSZ: int = 480
    CLASSIFIER_FAIL_OPEN: bool = True             # on model error, accept (degrade gracefully)

    # --- Data capture (ML phase: build the PET-vs-other dataset) ---
    # Saves the full frame per trigger (not an entry-hole crop — too tight to be
    # a useful training image); labeling happens later against the manifest.
    CAPTURE_ENABLED: bool = True
    CAPTURE_DIR: str = "~/rvm_data/captures"

settings = Settings()
