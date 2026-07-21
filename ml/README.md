# ML phase — PET-vs-other ROI classifier

Branch: `ml-roi-classifier`.

## Goal

Reward only **PET**. Today the detector accepts *any* sustained motion in the
ROI. The ML phase adds a classifier that looks at the ROI crop on each trigger
and decides **PET vs other plastic/material**, so only real PET earns points.

## Design (Gall's Law)

Keep the cheap motion detector as the **trigger**; do the expensive ML work
only when it fires. The seam is one line in
[`rvm_api/app/detector.py`](../rvm_api/app/detector.py) where a sustained-motion
trigger currently calls `register_accept()`. The classifier slots in there:
crop → classify → accept **iff** PET, else reject.

Inference runs **on the Pi**, on-trigger only (cooldown-gated, ~1 call every few
seconds), so a bare Pi 4 keeps up — no accelerator needed yet. `~/yolov5` and
`~/yolov5n.pt` are already staged on the device.

## Stages

1. **Data capture — DONE (this commit).**
   Every motion trigger saves the clean ROI crop + full frame + metadata.
   - Module: [`rvm_api/app/capture.py`](../rvm_api/app/capture.py)
   - Toggle/knobs: `CAPTURE_*` in [`settings.py`](../rvm_api/app/settings.py)
   - API: `GET /capture/stats`, `POST /capture/config {enabled}`,
     `GET /capture/image/<name>`
   - Data lands in `~/rvm_data/captures/` (see layout below). Nothing is labeled
     yet — labels start `null`.

2. **Labeling tool — NEXT.**
   A small `/label` kiosk-style page: show an unlabeled `_roi.jpg`, tap
   **PET / Other / Discard**, write the label back into `manifest.jsonl`. Runs
   on the Pi's touch panel or any browser. Target a few hundred of each class
   before training.

3. **Train.**
   Small image classifier on the labeled crops (MobileNetV3-small or
   `yolov5-cls`), export to a Pi-friendly format (TorchScript / ONNX). Training
   scripts live here in `ml/`. Watch class balance and hard negatives
   (hands, non-PET bottles, empties).

4. **Inference gate.**
   A stable `Classifier.classify(crop) -> (label, confidence)` interface; plug
   the trained model in at the detector trigger. `register_accept` only on PET
   above a confidence threshold, else `register_reject`. Keep capture running to
   grow the set and catch drift.

## Dataset layout

```
~/rvm_data/captures/
  YYYY-MM-DD/
    <ts>_<code>_roi.jpg     padded ROI crop  (training image)
    <ts>_<code>_full.jpg    full frame       (context)
  manifest.jsonl            one record per sample
```

`manifest.jsonl` record:

```json
{"ts":"20260721-022400","code":"AB12CD34","source":"auto",
 "roi":"2026-07-21/20260721-022400_AB12CD34_roi.jpg",
 "full":"2026-07-21/20260721-022400_AB12CD34_full.jpg",
 "roi_box":[222,102,398,278],"roi_circle":[310,190,55],
 "hot_pixels":1834,"label":null}
```

`label` ∈ `{null, "pet", "other", "discard"}` (filled by the labeling tool).

## Deploy note

Capture writes under `$HOME`, no schema/service changes beyond the new routes.
When deploying this branch to the Pi, restart `rvm.service` and confirm
`GET /capture/stats` returns `enabled:true`. Then drop a few PET bottles and
non-PET items through the machine to seed the set.
