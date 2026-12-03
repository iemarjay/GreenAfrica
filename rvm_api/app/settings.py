import os
from pydantic import BaseModel, Field


def _env_int(name: str, default: int) -> int:
    try:
        return int(os.environ[name])
    except (KeyError, ValueError):
        return default


class Settings(BaseModel):
    # Camera
    CAM_INDEX: int = 0
    FRAME_W: int = 640
    FRAME_H: int = 480

    # Camera image controls, applied via v4l2-ctl on open (OpenCV's CAP_PROP_*
    # exposure/WB mappings are unreliable on UVC). Without these the A4Tech cam
    # boots to a ~50us exposure with white balance off — near-black, blue-cast
    # frames. Auto exposure gives a sharp, full-colour frame.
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

    # -- Offline vouchers / WhatsApp --------------------------------------
    # This machine's slot in the fleet (0..4095). Provisioned per device.
    DEVICE_ID: int = Field(default_factory=lambda: _env_int("RVM_DEVICE_ID", 0))
    # This machine's signing key, hex (32 bytes). Derived at provisioning time
    # from the fleet root secret, which the machine itself never holds - see
    # bot/scripts/provision-device.mjs. The Worker re-derives the same value,
    # which is the whole reason an offline code verifies.
    DEVICE_KEY_HEX: str = Field(
        default_factory=lambda: os.environ.get("RVM_DEVICE_KEY", "")
    )
    # Bot number in wa.me form (digits only, country code, no +).
    WA_BOT_NUMBER: str = Field(
        default_factory=lambda: os.environ.get("RVM_WA_NUMBER", "")
    )

    @property
    def device_key(self) -> bytes:
        """The provisioned key, or a deterministic dev key derived from zeros.

        The fallback keeps a fresh checkout runnable; it is not a secret and
        the service warns loudly when it is in use.
        """
        if self.DEVICE_KEY_HEX:
            return bytes.fromhex(self.DEVICE_KEY_HEX)
        from .voucher import derive_device_key

        return derive_device_key(b"\x00" * 32, self.DEVICE_ID)

    @property
    def has_provisioned_key(self) -> bool:
        return bool(self.DEVICE_KEY_HEX)

settings = Settings()
