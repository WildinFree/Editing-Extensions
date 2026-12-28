# BEN3 Cutout

Minimal Adobe Premiere Pro (`CEP 12`) panel that removes video backgrounds locally using **[ComfyUI-BEN3](https://github.com/visualbruno/ComfyUI-BEN3)** and imports the result into your **BEN3 Cutouts** Media Pool bin with a `_noBG` suffix.

## What It Does

- **Drop or Load** a clip from Windows Explorer, the Media Pool, or the Timeline.
- **Optional trim** with simple `Start (s)` / `End (s)` inputs.
- **Silent local engine** — starts ComfyUI headlessly in the background if not already running, while trimming the clip in parallel.
- **Transparent export** — outputs **ProRes 4444 `.mov`** (`yuva444p12le` alpha, original FPS & audio preserved) and imports it directly into your project's `BEN3 Cutouts` bin.
- **Compact UI** (`290×260` default, shrinks to `220×190`) matching Premiere Pro's UI brightness automatically.

## Requirements

- Windows + **Adobe Premiere Pro** (tested on `2025 / 25.5`, CEP 12)
- Local **[ComfyUI](https://github.com/Comfy-Org/ComfyUI)** (`0.50+` for native `mov` / `prores` export) with **[ComfyUI-BEN3](https://github.com/visualbruno/ComfyUI-BEN3)** and the official `PramaLLC/BEN3` (`ben3.pth`) checkpoint
- `ffmpeg` and `ffprobe`

## Install

1. Check paths in [`js/config.js`](./js/config.js) (`portableDir`, `pythonExe`, `ffmpegPath`, `ffprobePath`, `outputVideoDir`).
2. Run PowerShell inside this folder (no Administrator rights needed):
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\install.ps1
   ```
   This copies the panel to `%APPDATA%\Adobe\CEP\extensions\com.ben3.bgremover` and sets `HKCU:\Software\Adobe\CSXS.12\PlayerDebugMode = 1`.
3. Restart Premiere Pro and open **`Window → Extensions → BEN3 Cutout`**.

## Settings (Gear Icon)

| Setting | Default | Notes |
|---|---|---|
| **Suffix** | `_noBG` | Appended to the exported filename (auto-numbers `_2`, `_3` to avoid overwrites) |
| **Output** | `Transparent (.mov)` | Switch to `Green screen (.mp4)` if you prefer chroma key output |
| **Smooth** | `0.10` | Temporal smoothing across frames (`0.00` for crisp animation, `0.2–0.4` for calmer shots) |
| **Edge** | `0` / `0` | Mask offset (shrink/grow) and feather blur radius |
| **Clear cache** | — | Deletes temporary staged clips without touching exported `.mov` files |
