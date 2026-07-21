# GreenAfrica

Reverse vending machines (RVMs) that reward PET recycling with Hedera-backed Green Points.

## Monorepo

| Folder     | What                                                        | Stack                       |
| ---------- | ---------------------------------------------------------- | --------------------------- |
| `rvm_api`  | Runs ON the machine: camera → CV detection → events/QR/API  | FastAPI, OpenCV, WebSockets |
| `rvm`      | Thin tablet client (being moved onto the Pi itself)         | Expo, React Native          |
| `webapp`   | Consumer dashboard (impact, rewards, referrals)            | Next.js 15, Tailwind, Firebase |
| `contract` | RVM registry / deposits / redemptions                     | Hardhat, Solidity 0.8, Hedera |

## The Pi (RVM device)

- SSH `iemarjay@192.168.101.10` (passwordless sudo). Code at `~/rvm_api`, run via the `~/yoloenv` venv.
- `rvm_api` runs as systemd unit **`rvm.service`** on `:5000` (auto-starts on boot).
- Camera: A4Tech USB webcam on `/dev/video0`. Detector is classical MOG2/absdiff motion detection in a circular ROI — **not an ML model yet** (that's the roadmap).
- Display: 4" MPI4008 HDMI panel, 480x800 portrait, resistive touch; labwc/Wayland desktop.

## Gotchas

- **Only one process may open the camera.** UI/tools must consume `/stream` or `/frame.jpg` — never open `/dev/video0` directly (it'll fight `rvm.service`).
- Chromium renders raw MJPEG (`/stream`) **blank** as a top-level page. Wrap it in an `<img>` in an HTML page.
- Known bug: if the USB camera enumerates after `rvm.service` starts at boot, the detector thread dies (`[FATAL] Camera not available`) and the API serves a blank stream. Needs wait-for-camera + `Restart=`.
- Screenshot the Pi's screen: `XDG_RUNTIME_DIR=/run/user/1000 WAYLAND_DISPLAY=wayland-0 grim out.png`.

## Direction

Move the UI off the tablet onto the Pi. Target shell: **Tauri 2** wrapping a web frontend (needs native FS/USB for datasets + model files); Python keeps owning camera + CV. Build the operator console first, recycler kiosk later. CV follows Gall's Law: keep motion detection as a cheap trigger, add ML to classify the ROI crop (PET vs other plastic) only on trigger.
