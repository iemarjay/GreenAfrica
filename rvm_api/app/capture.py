"""Trigger-time data capture for the ML phase.

Gall's Law CV roadmap: keep motion detection as the cheap trigger, and only
on trigger do the expensive work. Step 1 of the ML phase is *data collection* —
every motion trigger saves the FULL frame (the training image), so a
PET-vs-other dataset accumulates while the machine runs normally. Labeling
happens later, offline/against the manifest.

We save the whole frame rather than a padded entry-hole crop: that crop was too
tight to be a useful training image (blurred, partial objects), and the ML path
now classifies the full view.

Layout under CAPTURE_DIR:
    <root>/
      YYYY-MM-DD/
        <ts>_<code>.jpg          full frame (the training image)
      manifest.jsonl             one JSON record per sample; "label" starts null
"""
import json, os, threading, time
from pathlib import Path
from typing import Optional

import cv2

from .settings import settings


class CaptureManager:
    def __init__(self):
        self.root = Path(os.path.expanduser(settings.CAPTURE_DIR)).resolve()
        self.manifest = self.root / "manifest.jsonl"
        self._lock = threading.Lock()
        self.total = 0
        try:
            self.root.mkdir(parents=True, exist_ok=True)
            if self.manifest.exists():
                with self.manifest.open() as f:
                    self.total = sum(1 for _ in f)
        except Exception as e:
            print(f"[capture] init error: {e}")

    def save_trigger(self, frame, cx: int, cy: int, r: int,
                     code: Optional[str], hot_pixels: int, source: str = "auto",
                     extra: Optional[dict] = None) -> Optional[str]:
        """Persist a CLEAN frame (before HUD overlay) as a training image.

        Wrapped so a disk/encode failure can never kill the detector thread.
        `cx, cy, r` are the motion ROI circle, recorded for reference only.
        Returns the manifest-relative image path, or None if disabled/failed.
        """
        if not settings.CAPTURE_ENABLED:
            return None
        try:
            if frame is None or frame.size == 0:
                return None

            ts = time.strftime("%Y%m%d-%H%M%S")
            day = time.strftime("%Y-%m-%d")
            stem = f"{ts}_{code or 'NOCODE'}"
            (self.root / day).mkdir(parents=True, exist_ok=True)

            img_name = f"{day}/{stem}.jpg"
            cv2.imwrite(str(self.root / img_name), frame, [int(cv2.IMWRITE_JPEG_QUALITY), 92])

            rec = {
                "ts": ts, "code": code, "source": source,
                "image": img_name,
                "roi_circle": [cx, cy, r],
                "hot_pixels": int(hot_pixels),
                "label": None,
            }
            if extra:
                rec.update(extra)
            with self._lock:
                with self.manifest.open("a") as f:
                    f.write(json.dumps(rec) + "\n")
                self.total += 1
            return img_name
        except Exception as e:
            print(f"[capture] save error: {e}")
            return None

    def save_shot(self, frame, label: str, source: str = "collect") -> Optional[str]:
        """Save a deliberately-labeled frame for the training set.

        Used by the present-then-drop collection tool: the operator presents an
        item, picks its category, and we bank the CLEAN frame under
        `<root>/labeled/<label>/`. The manifest record has `label` already set,
        so these images are training-ready with no offline labeling step.
        """
        try:
            if frame is None or frame.size == 0:
                return None
            safe = "".join(c for c in label if c.isalnum() or c in ("-", "_")).strip("-_") or "unknown"
            ts = time.strftime("%Y%m%d-%H%M%S-") + str(int((time.time() % 1) * 1000)).zfill(3)
            rel = f"labeled/{safe}/{ts}.jpg"
            (self.root / "labeled" / safe).mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(self.root / rel), frame, [int(cv2.IMWRITE_JPEG_QUALITY), 92])

            rec = {"ts": ts, "source": source, "image": rel, "label": safe}
            with self._lock:
                with self.manifest.open("a") as f:
                    f.write(json.dumps(rec) + "\n")
                self.total += 1
            return rel
        except Exception as e:
            print(f"[capture] save_shot error: {e}")
            return None

    def label_counts(self) -> dict:
        """Per-label image counts under labeled/, for the collection UI progress."""
        counts = {}
        base = self.root / "labeled"
        try:
            if base.is_dir():
                for d in sorted(base.iterdir()):
                    if d.is_dir():
                        counts[d.name] = sum(1 for _ in d.glob("*.jpg"))
        except Exception as e:
            print(f"[capture] label_counts error: {e}")
        return counts

    def stats(self) -> dict:
        labeled, by_label, recent = 0, {}, []
        try:
            if self.manifest.exists():
                with self.manifest.open() as f:
                    lines = f.readlines()
                for line in lines:
                    try:
                        rec = json.loads(line)
                    except Exception:
                        continue
                    lbl = rec.get("label")
                    if lbl:
                        labeled += 1
                        by_label[lbl] = by_label.get(lbl, 0) + 1
                recent = [json.loads(l) for l in lines[-10:] if l.strip()]
        except Exception as e:
            print(f"[capture] stats error: {e}")
        return {
            "enabled": settings.CAPTURE_ENABLED,
            "dir": str(self.root),
            "total": self.total,
            "labeled": labeled,
            "unlabeled": max(0, self.total - labeled),
            "by_label": by_label,
            "recent": recent,
        }


# Module-level singleton, mirrors the `state` / `detector` pattern.
capture = CaptureManager()
