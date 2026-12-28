/**
 * BEN3 Cutout v2.0 - Focused, zero-preview Media Pool tool for Premiere Pro 2025.
 * Drop clip -> removes background -> imports <name>_noBG.mov into BEN3 Cutouts bin.
 */
(function () {
    "use strict";

    var cs = new window.CSInterface();
    var config = window.BEN3_CONFIG;
    var pipeline = null;
    var pipelineError = "";

    function loadPipelineModule() {
        var req = (typeof cep_node !== "undefined" && cep_node && typeof cep_node.require === "function")
            ? cep_node.require
            : (typeof require === "function" ? require : null);
        if (!req) {
            pipelineError = "Node.js is disabled in CEP.";
            return null;
        }
        var nodePath = req("path");
        var candidates = [];
        try {
            var extDir = cs.getSystemPath(window.CSInterface.SystemPath.EXTENSION) || "";
            extDir = extDir.replace(/^file:\/\/\//i, "").replace(/^file:\/\//i, "");
            try { extDir = decodeURIComponent(extDir); } catch (e) {}
            if (extDir) {
                if (/^[a-zA-Z]:/.test(extDir)) { extDir = extDir.replace(/\//g, "\\"); }
                candidates.push(nodePath.join(extDir, "js", "pipeline.js"));
            }
        } catch (e) {}
        try {
            if (typeof __dirname !== "undefined" && __dirname) {
                candidates.push(nodePath.join(__dirname, "pipeline.js"));
                candidates.push(nodePath.join(__dirname, "js", "pipeline.js"));
            }
        } catch (e) {}
        candidates.push("./js/pipeline.js");

        var errors = [];
        for (var i = 0; i < candidates.length; i++) {
            try {
                return req(candidates[i]);
            } catch (err) {
                errors.push(candidates[i] + ": " + err.message);
            }
        }
        pipelineError = errors[0] || "Could not load pipeline.js";
        return null;
    }

    pipeline = loadPipelineModule();

    var state = {
        busy: false,
        clip: null,
        fullDuration: 0,
        lastOutputPath: ""
    };

    function $(id) { return document.getElementById(id); }

    function setEngine(cls, label) {
        $("engineDot").className = "engine-dot" + (cls ? " " + cls : "");
        $("engineText").textContent = label || "";
    }

    function showStatus(msg, kind, showActions) {
        var card = $("statusCard");
        if (!msg) {
            card.className = "status-card hidden";
            $("statusMsg").textContent = "";
            $("statusActions").classList.add("hidden");
            return;
        }
        card.className = "status-card is-" + (kind || "ok");
        $("statusMsg").textContent = msg;
        $("statusActions").classList.toggle("hidden", !showActions);
    }

    function setProgress(active, msg, pct) {
        $("progressWrap").classList.toggle("hidden", !active);
        if (active) {
            $("progressFill").style.width = Math.max(4, Math.min(100, Math.round((pct || 0.08) * 100))) + "%";
            $("progressText").textContent = msg || "Working…";
        } else {
            $("progressFill").style.width = "0%";
        }
    }

    function getProjectDir() {
        return new Promise(function (resolve) {
            if (!cs.isHosted()) { resolve(""); return; }
            cs.evalScript("ben3_getProjectDir()", function (raw) {
                try {
                    var res = JSON.parse(raw);
                    resolve(res && res.ok ? (res.projectDir || "") : "");
                } catch (e) { resolve(""); }
            });
        });
    }

    function updateOutNamePreview() {
        if (!state.clip) { return; }
        var ext = $("optBackground").value === "alpha" ? ".mov" : ".mp4";
        var suf = ($("optSuffix").value || "_noBG").trim() || "_noBG";
        var base = state.clip.clipName.replace(/\.[^.]+$/, "");
        $("fileOut").textContent = "→ BG Cutouts\\" + base + suf + ext;
    }

    function applyHostSkin() {
        var env = cs.getHostEnvironment();
        if (!env || !env.appSkinInfo || !env.appSkinInfo.panelBackgroundColor) { return; }
        var c = env.appSkinInfo.panelBackgroundColor.color;
        if (!c) { return; }
        var r = Math.round(c.red || 29);
        var g = Math.round(c.green || 29);
        var b = Math.round(c.blue || 29);
        var hex = function (v) {
            var cl = Math.max(0, Math.min(255, Math.round(v)));
            return (cl < 16 ? "0" : "") + cl.toString(16);
        };
        var lum = 0.299 * r + 0.587 * g + 0.114 * b;
        var s = document.documentElement.style;
        s.setProperty("--bg-app", "#" + hex(r) + hex(g) + hex(b));
        if (lum < 128) {
            s.setProperty("--bg-surface", "#" + hex(r + 9) + hex(g + 9) + hex(b + 9));
            s.setProperty("--bg-well", "#" + hex(r - 8) + hex(g - 8) + hex(b - 8));
            s.setProperty("--bg-control", "#" + hex(r + 18) + hex(g + 18) + hex(b + 18));
            s.setProperty("--bg-control-hover", "#" + hex(r + 28) + hex(g + 28) + hex(b + 28));
            s.setProperty("--border", "#" + hex(r + 24) + hex(g + 24) + hex(b + 24));
            s.setProperty("--border-subtle", "#" + hex(r + 14) + hex(g + 14) + hex(b + 14));
        } else {
            s.setProperty("--bg-surface", "#f4f4f4");
            s.setProperty("--bg-well", "#e8e8e8");
            s.setProperty("--bg-control", "#dddddd");
            s.setProperty("--bg-control-hover", "#cfcfcf");
            s.setProperty("--border", "#c8c8c8");
            s.setProperty("--border-subtle", "#d8d8d8");
            s.setProperty("--text", "#1e1e1e");
            s.setProperty("--text-dim", "#525252");
            s.setProperty("--text-muted", "#777777");
        }
    }

    function warmEngineSilently() {
        if (!pipeline) { return; }
        pipeline.checkServer(config.comfyUrl).then(function (srv) {
            if (srv.online) { setEngine("is-ready", ""); return; }
            setEngine("is-booting", "starting…");
            pipeline.ensureServerRunning().then(function () {
                setEngine("is-ready", "");
            }).catch(function () {
                setEngine("is-err", "offline");
            });
        });
    }

    function setClip(clip, totalDur, startSec, endSec) {
        state.clip = clip;
        state.fullDuration = Math.max(0.1, totalDur || 0.1);
        var s = Math.max(0, Math.min(startSec || 0, state.fullDuration - 0.1));
        var e = (endSec && endSec > s + 0.05) ? Math.min(endSec, state.fullDuration) : state.fullDuration;

        $("dropzone").classList.add("has-file");
        $("dropEmpty").classList.add("hidden");
        $("fileInfo").classList.remove("hidden");
        $("fileName").textContent = clip.clipName;
        $("fileDur").textContent = state.fullDuration.toFixed(1) + "s";
        updateOutNamePreview();

        $("inputStart").max = state.fullDuration.toFixed(1);
        $("inputEnd").max = state.fullDuration.toFixed(1);
        $("inputStart").value = s.toFixed(1);
        $("inputEnd").value = e.toFixed(1);
        $("trimRow").classList.remove("hidden");
        showStatus("", "");
    }

    function clearClip() {
        state.clip = null;
        state.fullDuration = 0;
        $("dropzone").classList.remove("has-file");
        $("dropEmpty").classList.remove("hidden");
        $("fileInfo").classList.add("hidden");
        $("trimRow").classList.add("hidden");
        showStatus("", "");
    }

    function getTrimRange() {
        var s = parseFloat($("inputStart").value);
        var e = parseFloat($("inputEnd").value);
        if (isNaN(s) || s < 0) { s = 0; }
        if (isNaN(e) || e <= s + 0.05) { e = state.fullDuration; }
        if (s >= state.fullDuration - 0.05) { s = Math.max(0, state.fullDuration - 0.1); }
        e = Math.min(e, state.fullDuration);
        $("inputStart").value = s.toFixed(1);
        $("inputEnd").value = e.toFixed(1);
        return { start: s, duration: Math.max(0.05, e - s) };
    }

    function loadFromPath(mediaPath, clipName, sourceIn, clipDur) {
        if (!pipeline) {
            return Promise.reject(new Error("Engine failed to load: " + (pipelineError || "unknown")));
        }
        if (!mediaPath) {
            return Promise.reject(new Error("Clip has no local file path."));
        }
        return pipeline.probeMedia(mediaPath).then(function (probe) {
            var s = sourceIn || 0;
            var e = clipDur > 0 ? (s + clipDur) : probe.duration;
            setClip({ clipName: clipName || probe.fileName, mediaPath: mediaPath }, probe.duration, s, e);
            return state.clip;
        });
    }

    function loadSelection() {
        return new Promise(function (resolve, reject) {
            if (!cs.isHosted()) {
                reject(new Error("Drop a video file here."));
                return;
            }
            // Prefer Media Pool selection, fall back to Timeline selection.
            cs.evalScript("ben3_getProjectSelection()", function (poolRaw) {
                var poolRes = null;
                try { poolRes = JSON.parse(poolRaw); } catch (e) {}
                if (poolRes && poolRes.ok) {
                    loadFromPath(poolRes.mediaPath, poolRes.clipName, 0, 0).then(resolve).catch(reject);
                    return;
                }
                cs.evalScript("ben3_getTimelineSelection()", function (tlRaw) {
                    var tlRes = null;
                    try { tlRes = JSON.parse(tlRaw); } catch (e) {}
                    if (tlRes && tlRes.ok) {
                        loadFromPath(tlRes.mediaPath, tlRes.clipName, tlRes.sourceIn, tlRes.duration).then(resolve).catch(reject);
                        return;
                    }
                    reject(new Error("Drop a clip or select one in your Media Pool."));
                });
            });
        });
    }

    function importToMediaPool(filePath) {
        return new Promise(function (resolve) {
            if (!cs.isHosted()) {
                resolve({ ok: true, binName: "BG Cutouts", standalone: true });
                return;
            }
            var escaped = filePath.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
            cs.evalScript('ben3_importToPool("' + escaped + '")', function (raw) {
                try { resolve(JSON.parse(raw)); } catch (e) { resolve({ ok: false, error: "Import failed." }); }
            });
        });
    }

    function setBusy(busy) {
        state.busy = busy;
        $("btnRun").disabled = busy;
        $("btnLoad").disabled = busy;
        $("btnRun").textContent = busy ? "Working…" : "Remove Background";
    }

    function onRun() {
        if (state.busy) { return; }
        showStatus("", "");

        var execute = function () {
            if (!pipeline || !state.clip) { return; }
            var trim = getTrimRange();
            setBusy(true);
            setEngine("is-booting", "");
            setProgress(true, "Preparing clip…", 0.08);

            getProjectDir().then(function (projectDir) {
                return pipeline.runFullPipeline({
                    mediaPath: state.clip.mediaPath,
                    clipName: state.clip.clipName,
                    projectDir: projectDir,
                    sourceIn: trim.start,
                    duration: trim.duration,
                    settings: {
                        suffix: $("optSuffix").value || "_noBG",
                        background: $("optBackground").value,
                        temporal_smoothing: parseFloat($("optSmooth").value) || 0,
                        mask_offset: parseInt($("optOffset").value, 10) || 0,
                        mask_blur: parseInt($("optBlur").value, 10) || 0
                    }
                }, function (evt) {
                    setProgress(true, evt.message, evt.progress);
                });
            }).then(function (res) {
                state.lastOutputPath = res.filePath;
                setProgress(true, "Adding to Media Pool…", 0.97);
                return importToMediaPool(res.filePath).then(function (imp) {
                    setBusy(false);
                    setProgress(false);
                    setEngine("is-ready", "");
                    if (imp && imp.ok) {
                        var where = imp.standalone ? "Saved" : ("Added to " + imp.binName);
                        showStatus(where + ": " + res.fileName + " (" + res.elapsedSec + "s)", "ok", true);
                    } else {
                        showStatus("Saved " + res.fileName + " (auto-import failed — drag from folder).", "err", true);
                    }
                });
            }).catch(function (err) {
                setBusy(false);
                setProgress(false);
                setEngine("is-err", "");
                showStatus(err.message || "Processing failed.", "err", false);
            });
        };

        if (!state.clip) {
            loadSelection().then(execute).catch(function (err) {
                showStatus(err.message, "err", false);
            });
        } else {
            execute();
        }
    }

    function handleDrop(e) {
        e.preventDefault();
        e.stopPropagation();
        $("dropzone").classList.remove("is-dragover");
        if (state.busy) { return; }
        showStatus("", "");

        var dt = e.dataTransfer;
        if (dt && dt.files && dt.files.length > 0 && dt.files[0].path) {
            loadFromPath(dt.files[0].path, dt.files[0].name, 0, 0).catch(function (err) {
                showStatus(err.message, "err", false);
            });
            return;
        }
        if (dt) {
            var raw = dt.getData("text/uri-list") || dt.getData("text/plain") || "";
            if (raw) {
                var first = raw.trim().split(/\r?\n/)[0].trim();
                var candidate = first.replace(/^file:\/\/\//i, "").replace(/^file:\/\//i, "");
                try { candidate = decodeURIComponent(candidate); } catch (decErr) {}
                if (/^[a-zA-Z]:[\\/]/.test(candidate)) {
                    loadFromPath(candidate.replace(/\//g, "\\"), "", 0, 0).catch(function () {
                        loadSelection().catch(function (err) { showStatus(err.message, "err", false); });
                    });
                    return;
                }
            }
        }
        loadSelection().catch(function (err) { showStatus(err.message, "err", false); });
    }

    function wireEvents() {
        var depth = 0;
        document.body.addEventListener("dragenter", function (e) {
            e.preventDefault();
            depth++;
            $("dropzone").classList.add("is-dragover");
        });
        document.body.addEventListener("dragover", function (e) {
            e.preventDefault();
            if (e.dataTransfer) { e.dataTransfer.dropEffect = "copy"; }
        });
        document.body.addEventListener("dragleave", function (e) {
            e.preventDefault();
            depth = Math.max(0, depth - 1);
            if (depth === 0) { $("dropzone").classList.remove("is-dragover"); }
        });
        document.body.addEventListener("drop", function (e) {
            depth = 0;
            handleDrop(e);
        });

        $("dropzone").addEventListener("click", function () {
            if (!state.clip && !state.busy) {
                loadSelection().catch(function (err) { showStatus(err.message, "err", false); });
            }
        });

        $("inputStart").addEventListener("change", getTrimRange);
        $("inputEnd").addEventListener("change", getTrimRange);
        $("btnLoad").addEventListener("click", function () {
            showStatus("", "");
            loadSelection().catch(function (err) { showStatus(err.message, "err", false); });
        });
        $("btnRun").addEventListener("click", onRun);
        $("btnReveal").addEventListener("click", function () {
            if (pipeline && state.lastOutputPath) { pipeline.revealInExplorer(state.lastOutputPath); }
        });
        $("btnClear").addEventListener("click", clearClip);

        $("optSuffix").addEventListener("input", updateOutNamePreview);
        $("optBackground").addEventListener("change", updateOutNamePreview);
        $("optSmooth").addEventListener("input", function () {
            $("optSmoothVal").textContent = parseFloat(this.value).toFixed(2);
        });
        $("btnToggleOpts").addEventListener("click", function () {
            var d = $("optsDrawer");
            var open = d.classList.contains("hidden");
            d.classList.toggle("hidden", !open);
            this.setAttribute("aria-expanded", open ? "true" : "false");
        });
        $("btnClearCache").addEventListener("click", function () {
            if (!pipeline) { return; }
            var n = pipeline.clearTempFiles();
            showStatus("Cleared " + n + " temp file" + (n === 1 ? "" : "s") + ".", "ok", false);
        });
    }

    function init() {
        applyHostSkin();
        cs.addEventListener(window.CSInterface.THEME_COLOR_CHANGED_EVENT, applyHostSkin);
        wireEvents();
        if (!pipeline && pipelineError) {
            setEngine("is-err", "load error");
            showStatus(pipelineError, "err", false);
            return;
        }
        warmEngineSilently();
    }

    document.addEventListener("DOMContentLoaded", init);
})();
