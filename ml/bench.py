#!/usr/bin/env python3
"""Local, on-device model bench for the RVM ML phase.

Runs a YOLO model fully locally (no cloud/hosted inference) against either:
  - live camera frames pulled from rvm_api's /frame.jpg  (never opens
    /dev/video0 directly — that stays owned by rvm.service), or
  - a folder of captured images (e.g. ~/rvm_data/captures).

Prints per-frame detections + inference timing so "is this model good/fast
enough on the Pi" becomes a measurement instead of a guess.

Examples:
  python bench.py --model yolov8n.pt --imgsz 320 --frames 20
  python bench.py --model yolov8n.pt --source ~/rvm_data/captures --save
  python bench.py --model yolov8n.pt --classes bottle,cup --imgsz 320
"""
import argparse, glob, os, statistics, time, urllib.request
from pathlib import Path

import cv2
import numpy as np
from ultralytics import YOLO


def frames_from_url(url, n):
    out = []
    for i in range(n):
        try:
            data = urllib.request.urlopen(url, timeout=5).read()
            img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
            if img is not None:
                out.append((f"live-{i:02d}", img))
        except Exception as e:
            print(f"  fetch {i} failed: {e}")
        time.sleep(0.05)
    return out


def frames_from_dir(path):
    root = os.path.expanduser(path)
    files = sorted(glob.glob(os.path.join(root, "**", "*.jpg"), recursive=True))
    out = []
    for f in files:
        img = cv2.imread(f)
        if img is not None:
            out.append((os.path.relpath(f, root), img))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="yolov8n.pt")
    ap.add_argument("--source", default="http://localhost:5000/frame.jpg")
    ap.add_argument("--frames", type=int, default=20, help="frame count for a URL source")
    ap.add_argument("--imgsz", type=int, default=320)
    ap.add_argument("--conf", type=float, default=0.25)
    ap.add_argument("--classes", default="", help="comma-separated class names to keep")
    ap.add_argument("--save", action="store_true", help="write annotated frames to ./bench_out")
    args = ap.parse_args()

    print(f"[bench] loading {args.model} ...")
    model = YOLO(args.model)
    names = model.names
    print(f"[bench] {len(names)} classes: {list(names.values())}")

    frames = (frames_from_url(args.source, args.frames)
              if args.source.startswith("http") else frames_from_dir(args.source))
    print(f"[bench] {len(frames)} frames from {args.source}\n")
    if not frames:
        print("no frames — is rvm.service up / is the path right?")
        return

    keep = {s.strip().lower() for s in args.classes.split(",") if s.strip()}
    outdir = Path("bench_out")
    if args.save:
        outdir.mkdir(exist_ok=True)

    # warmup (first inference includes lazy init and is not representative)
    model.predict(frames[0][1], imgsz=args.imgsz, conf=args.conf, verbose=False)

    times = []
    for name, img in frames:
        t0 = time.perf_counter()
        res = model.predict(img, imgsz=args.imgsz, conf=args.conf, verbose=False)[0]
        times.append((time.perf_counter() - t0) * 1000)
        dets = []
        for b in res.boxes:
            cls = names[int(b.cls)]
            if keep and cls.lower() not in keep:
                continue
            dets.append(f"{cls}:{float(b.conf):.2f}")
        print(f"{name:26s} {times[-1]:6.0f}ms  {', '.join(dets) or '(none)'}")
        if args.save:
            cv2.imwrite(str(outdir / Path(name).name), res.plot())

    body = times[1:] or times
    avg = statistics.mean(body)
    print(f"\n[bench] {args.model} @ imgsz={args.imgsz}: avg {avg:.0f}ms -> "
          f"{1000/avg:.1f} FPS  (n={len(body)}, min {min(body):.0f} / max {max(body):.0f})")
    if args.save:
        print(f"[bench] annotated frames in {outdir.resolve()}")


if __name__ == "__main__":
    main()
