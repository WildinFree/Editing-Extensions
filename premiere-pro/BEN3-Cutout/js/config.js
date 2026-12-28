/**
 * Local paths and defaults for BEN3 Cutout.
 */
(function (root, factory) {
    if (typeof module === "object" && module.exports) {
        module.exports = factory();
    } else {
        root.BEN3_CONFIG = factory();
    }
})(typeof window !== "undefined" ? window : global, function () {
    return {
        comfyUrl: "http://127.0.0.1:8188",
        portableDir: "D:\\Documents\\Tools\\AI Tools\\ComfyUI_windows_portable",
        pythonExe: "D:\\Documents\\Tools\\AI Tools\\ComfyUI_windows_portable\\python_embeded\\python.exe",
        comfyMainPy: "D:\\Documents\\Tools\\AI Tools\\ComfyUI_windows_portable\\ComfyUI\\main.py",
        comfyDir: "D:\\Documents\\Tools\\AI Tools\\ComfyUI_windows_portable\\ComfyUI",
        launcherBat: "D:\\Documents\\Tools\\AI Tools\\Start-ComfyUI-BEN3.bat",
        inputDir: "D:\\Documents\\Tools\\AI Tools\\ComfyUI_windows_portable\\ComfyUI\\input",
        stagingDir: "D:\\Documents\\Tools\\AI Tools\\ComfyUI_windows_portable\\ComfyUI\\input\\premiere_staging",
        outputDir: "D:\\Documents\\Tools\\AI Tools\\ComfyUI_windows_portable\\ComfyUI\\output",
        outputVideoDir: "D:\\Documents\\Tools\\AI Tools\\ComfyUI_windows_portable\\ComfyUI\\output\\video",
        previewDir: "D:\\Documents\\Tools\\AI Tools\\ComfyUI_windows_portable\\ComfyUI\\output\\video\\_premiere_previews",
        ffmpegPath: "C:\\ffmpeg\\bin\\ffmpeg.exe",
        ffprobePath: "C:\\ffmpeg\\bin\\ffprobe.exe",
        defaults: {
            checkpoint: "ben3.pth",
            precision: "auto",
            image_size: 1024,
            background: "alpha",
            background_color: "#00FF00",
            hypothesis: "auto (classifier)",
            batch_size: 1,
            temporal_smoothing: 0.10,
            mask_threshold: 0.0,
            mask_offset: 0,
            mask_blur: 0,
            invert_mask: false
        }
    };
});
