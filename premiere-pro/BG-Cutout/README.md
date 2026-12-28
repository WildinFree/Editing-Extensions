# BG Cutout

Minimal Adobe Premiere Pro (`CEP 12`) panel that removes video backgrounds locally via **[ComfyUI-BEN3](https://github.com/visualbruno/ComfyUI-BEN3)**, saves the result in a `BG Cutouts/` folder **right next to your `.prproj` file**, and imports it into your **BG Cutouts** Media Pool bin.

## What It Does

- **Drop or Load** a clip from Windows Explorer, the Media Pool, or the Timeline.
- **Optional trim** with simple `Start (s)` / `End (s)` inputs.
- **Silent local engine** — starts ComfyUI headlessly in the background while trimming in parallel.
- **Clean project storage** — moves finished cutouts into `<project_folder>\BG Cutouts\<clip>_noBG.mov` (falls back to `<clip_folder>\BG Cutouts\` if the project is unsaved) and deletes the temporary file from ComfyUI's output folder.
- **Compact UI** (`290×260` default, shrinks to `220×190`) matching Premiere Pro's UI brightness automatically.

## Requirements

- Windows + **Adobe Premiere Pro** (tested on `2025 / 25.5`, CEP 12)
- Local **[ComfyUI](https://github.com/Comfy-Org/ComfyUI)** (`0.50+` for native `mov` / `prores` export) with **[ComfyUI-BEN3](https://github.com/visualbruno/ComfyUI-BEN3)** and `PramaLLC/BEN3` (`ben3.pth`)
- `ffmpeg` and `ffprobe`

## Install

1. Check paths in [`js/config.js`](./js/config.js) (`portableDir`, `pythonExe`, `ffmpegPath`, `ffprobePath`).
2. Run inside this folder (no Administrator access needed):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install.ps1
   ```
   Installs to `%APPDATA%\Adobe\CEP\extensions\com.editing.bgcutout` (removing the old `com.ben3.bgremover` folder if present) and sets `HKCU:\Software\Adobe\CSXS.12\PlayerDebugMode = 1`.
3. Restart Premiere Pro and open **`Window → Extensions → BG Cutout`**.

## Settings (Gear Icon)

| Setting | Default | Notes |
|---|---|---|
| **Suffix** | `_noBG` | Appended to the exported filename (auto-numbers `_2`, `_3` to avoid overwrites) |
| **Output** | `Transparent (.mov)` | Switch to `Green screen (.mp4)` if you prefer chroma key output |
| **Smooth** | `0.10` | Temporal smoothing across frames (`0.00` for crisp animation, `0.2–0.4` for calmer shots) |
| **Edge** | `0` / `0` | Mask offset (shrink/grow) and feather blur radius |
| **Clear cache** | — | Clears temporary staged clips without touching exported files |
