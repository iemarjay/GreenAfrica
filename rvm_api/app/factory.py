import logging

from .camera import open_camera
from .detector import Detector
from .device import DeviceIdentity
from .settings import settings

log = logging.getLogger(__name__)

# Global singletons for app lifetime
_cap = open_camera()
detector = Detector(_cap)

if not settings.has_provisioned_key:
    log.warning(
        "RVM_DEVICE_KEY is unset — signing vouchers with a derived all-zero dev key. "
        "Codes from this machine are forgeable. Provision before field use."
    )

device = DeviceIdentity(settings.DEVICE_ID, settings.device_key)
