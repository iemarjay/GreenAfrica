"""Interim ML accept-gate.

A pretrained on-device detector decides whether the frame looks like it holds
an acceptable item (bottle / cup / container). This is a ROUGH stopgap until the
trained PET classifier lands — its whole job is to stop the machine rewarding
hands / books / random motion. It is NOT resin identification.

Runs fully local (ultralytics YOLO, weights cached on device — no cloud).
Fail-open by default: any load/inference error degrades to the previous
accept-on-motion behavior rather than bricking the machine.
"""
import threading
import time
from typing import Tuple

from .settings import settings


class Classifier:
    def __init__(self):
        self._model = None
        self._names = {}
        self._lock = threading.Lock()
        self._loaded = False
        self._load_error = None
        self.last = None  # last decision, for the /classify/status endpoint

    def _ensure_loaded(self):
        if self._loaded:
            return
        with self._lock:
            if self._loaded:
                return
            try:
                from ultralytics import YOLO
                t = time.time()
                self._model = YOLO(settings.CLASSIFIER_MODEL)
                self._names = self._model.names
                self._loaded = True
                print(f"[classifier] loaded {settings.CLASSIFIER_MODEL} in "
                      f"{time.time() - t:.1f}s ({len(self._names)} classes)")
            except Exception as e:
                self._load_error = str(e)
                self._loaded = True  # don't retry every trigger
                print(f"[classifier] LOAD FAILED: {e}")

    def warmup(self):
        self._ensure_loaded()

    def classify(self, img) -> Tuple[bool, str, float]:
        """Return (accepted, label, confidence) for a BGR frame."""
        if not settings.CLASSIFIER_ENABLED:
            return True, "gate-off", 1.0
        self._ensure_loaded()
        if self._model is None:
            return settings.CLASSIFIER_FAIL_OPEN, "load-error", 0.0
        try:
            res = self._model.predict(
                img, imgsz=settings.CLASSIFIER_IMGSZ,
                conf=settings.CLASSIFIER_CONF, verbose=False)[0]
            accept_set = {c.lower() for c in settings.CLASSIFIER_ACCEPT_CLASSES}
            best = ("none", 0.0)          # best detection overall (for reject reason)
            best_accept = (None, 0.0)     # best accept-class detection
            for b in res.boxes:
                label = self._names[int(b.cls)]
                conf = float(b.conf)
                if conf > best[1]:
                    best = (label, conf)
                if label.lower() in accept_set and conf > best_accept[1]:
                    best_accept = (label, conf)
            if best_accept[0] is not None:
                decision = (True, best_accept[0], best_accept[1])
            else:
                decision = (False, best[0], best[1])
        except Exception as e:
            print(f"[classifier] inference error: {e}")
            decision = (settings.CLASSIFIER_FAIL_OPEN, "infer-error", 0.0)

        self.last = {"accepted": decision[0], "label": decision[1],
                     "conf": round(decision[2], 3), "ts": time.strftime("%H:%M:%S")}
        return decision

    def status(self) -> dict:
        return {
            "enabled": settings.CLASSIFIER_ENABLED,
            "model": settings.CLASSIFIER_MODEL,
            "loaded": self._model is not None,
            "load_error": self._load_error,
            "accept_classes": settings.CLASSIFIER_ACCEPT_CLASSES,
            "conf": settings.CLASSIFIER_CONF,
            "imgsz": settings.CLASSIFIER_IMGSZ,
            "fail_open": settings.CLASSIFIER_FAIL_OPEN,
            "last": self.last,
        }


# Module-level singleton, mirrors detector / capture.
classifier = Classifier()
