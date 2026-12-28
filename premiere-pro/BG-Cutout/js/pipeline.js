/**
 * BEN3 Cutout v2.0 - Reliable, zero-preview background pipeline worker.
 * - Silently starts ComfyUI (windowsHide: true) and trims clip in parallel.
 * - Writes output directly with user suffix (e.g. clip_noBG.mov).
 * - Cleans up all staged intermediate files automatically.
 */
"use strict";

var fs = require("fs");
var path = require("path");
var http = require("http");
var https = require("https");
var url = require("url");
var cp = require("child_process");
var config = require(path.join(__dirname, "config.js"));

var _bootPromise = null;

function ensureDir(dir) {
    if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
    }
}

function sanitizeName(name) {
    return String(name || "clip")
        .replace(/[<>:"/\\|?*\x00-\x1F]+/g, "_")
        .replace(/\s+/g, "_")
        .replace(/_+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 80) || "clip";
}

function sanitizeSuffix(suffix) {
    var s = String(suffix || "_noBG").replace(/[<>:"/\\|?*\x00-\x1F]+/g, "").trim();
    return s || "_noBG";
}

function uniqueOutputPath(dir, baseName, suffix, ext) {
    ensureDir(dir);
    var candidate = path.join(dir, baseName + suffix + ext);
    if (!fs.existsSync(candidate)) { return candidate; }
    for (var i = 2; i < 999; i++) {
        var next = path.join(dir, baseName + suffix + "_" + i + ext);
        if (!fs.existsSync(next)) { return next; }
    }
    return path.join(dir, baseName + suffix + "_" + Date.now() + ext);
}

/**
 * Safely move a file even across different Windows drives (handles EXDEV).
 */
function moveFileSafe(src, dst) {
    ensureDir(path.dirname(dst));
    try {
        fs.renameSync(src, dst);
    } catch (err) {
        if (err && err.code === "EXDEV") {
            fs.copyFileSync(src, dst);
            try { fs.unlinkSync(src); } catch (e) {}
        } else {
            throw err;
        }
    }
}

function resolveOutputDir(projectDir, mediaPath) {
    var base = (projectDir && fs.existsSync(projectDir))
        ? projectDir
        : path.dirname(mediaPath);
    return path.join(base, "BG Cutouts");
}

function parseFpsRatio(ratioStr) {
    if (!ratioStr || typeof ratioStr !== "string") { return 0; }
    var parts = ratioStr.split("/");
    if (parts.length === 2) {
        var n = parseFloat(parts[0]);
        var d = parseFloat(parts[1]);
        if (d > 0 && isFinite(n / d)) { return n / d; }
    }
    var val = parseFloat(ratioStr);
    return isFinite(val) ? val : 0;
}

function runExecFile(bin, args, timeoutMs) {
    return new Promise(function (resolve, reject) {
        var child = cp.execFile(
            bin,
            args,
            { maxBuffer: 16 * 1024 * 1024, windowsHide: true, timeout: timeoutMs || 120000 },
            function (err, stdout, stderr) {
                if (err) {
                    var detail = (stderr || stdout || err.message || "").toString().trim();
                    reject(new Error(path.basename(bin) + " failed: " + detail.slice(-300)));
                    return;
                }
                resolve({ stdout: stdout, stderr: stderr });
            }
        );
        if (child && child.stdin) {
            try { child.stdin.end(); } catch (e) {}
        }
    });
}

function httpRequest(reqUrl, options, bodyBuffer) {
    return new Promise(function (resolve, reject) {
        var parsed = new url.URL(reqUrl);
        var isHttps = parsed.protocol === "https:";
        var mod = isHttps ? https : http;
        var reqOpts = {
            hostname: parsed.hostname,
            port: parsed.port || (isHttps ? 443 : 80),
            path: parsed.pathname + parsed.search,
            method: (options && options.method) || "GET",
            headers: (options && options.headers) || {},
            timeout: (options && options.timeout) || 15000
        };
        var req = mod.request(reqOpts, function (res) {
            var chunks = [];
            res.on("data", function (c) { chunks.push(c); });
            res.on("end", function () {
                resolve({ statusCode: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
            });
        });
        req.on("timeout", function () { req.destroy(new Error("Request timed out")); });
        req.on("error", reject);
        if (bodyBuffer) { req.write(bodyBuffer); }
        req.end();
    });
}

function checkServer(baseUrl) {
    return httpRequest((baseUrl || config.comfyUrl) + "/api/system_stats", { timeout: 2000 }).then(function (res) {
        return { online: res.statusCode === 200 };
    }).catch(function () {
        return { online: false };
    });
}

function startComfyUISilent() {
    if (!fs.existsSync(config.pythonExe) || !fs.existsSync(config.comfyMainPy)) {
        return Promise.reject(new Error("ComfyUI installation not found."));
    }
    var child = cp.spawn(
        config.pythonExe,
        ["-s", config.comfyMainPy, "--windows-standalone-build", "--listen", "127.0.0.1", "--port", "8188"],
        { cwd: config.portableDir, detached: true, stdio: "ignore", windowsHide: true }
    );
    child.unref();
    return Promise.resolve();
}

function ensureServerRunning(onTick) {
    if (_bootPromise) { return _bootPromise; }
    _bootPromise = checkServer(config.comfyUrl).then(function (srv) {
        if (srv.online) {
            _bootPromise = null;
            return srv;
        }
        return startComfyUISilent().then(function () {
            var t0 = Date.now();
            return new Promise(function (resolve, reject) {
                var poll = function () {
                    checkServer(config.comfyUrl).then(function (st) {
                        if (st.online) {
                            _bootPromise = null;
                            resolve(st);
                            return;
                        }
                        var elapsed = Math.round((Date.now() - t0) / 1000);
                        if (elapsed > 120) {
                            _bootPromise = null;
                            reject(new Error("Engine took too long to start. Try opening Start-ComfyUI-BEN3.bat once."));
                            return;
                        }
                        if (onTick) { onTick(elapsed); }
                        setTimeout(poll, 1200);
                    });
                };
                setTimeout(poll, 1500);
            });
        }).catch(function (err) {
            _bootPromise = null;
            throw err;
        });
    });
    return _bootPromise;
}

function probeMedia(filePath) {
    if (!fs.existsSync(filePath)) {
        return Promise.reject(new Error("File not found: " + path.basename(filePath)));
    }
    return runExecFile(config.ffprobePath, [
        "-v", "error", "-print_format", "json", "-show_format", "-show_streams", filePath
    ], 30000).then(function (res) {
        var info = JSON.parse(res.stdout.toString("utf8"));
        var v = null;
        var a = null;
        var streams = info.streams || [];
        for (var i = 0; i < streams.length; i++) {
            if (streams[i].codec_type === "video" && !v) { v = streams[i]; }
            if (streams[i].codec_type === "audio" && !a) { a = streams[i]; }
        }
        if (!v) {
            throw new Error("No video stream found in " + path.basename(filePath));
        }
        var stat = fs.statSync(filePath);
        var duration = (v.duration ? parseFloat(v.duration) : 0) ||
            (info.format && info.format.duration ? parseFloat(info.format.duration) : 0);
        var fpsRatio = (v.avg_frame_rate && v.avg_frame_rate !== "0/0") ? v.avg_frame_rate : (v.r_frame_rate || "0/0");
        return {
            filePath: filePath,
            fileName: path.basename(filePath),
            baseName: path.basename(filePath, path.extname(filePath)),
            sizeMB: Math.round((stat.size / (1024 * 1024)) * 100) / 100,
            duration: isFinite(duration) ? duration : 0,
            width: v.width || 0,
            height: v.height || 0,
            fps: Math.round(parseFpsRatio(fpsRatio) * 100) / 100,
            videoCodec: v.codec_name || "",
            pixFmt: v.pix_fmt || "",
            hasAlpha: /yuva|rgba|argb|bgra|abgr|gbra/i.test(v.pix_fmt || ""),
            hasAudio: !!a
        };
    });
}

function trimSegment(mediaPath, startSec, durationSec, outMp4) {
    ensureDir(path.dirname(outMp4));
    var start = Math.max(0, parseFloat(startSec) || 0);
    var dur = Math.max(0.04, parseFloat(durationSec) || 0);
    return probeMedia(mediaPath).then(function (probe) {
        var args = [
            "-nostdin", "-y",
            "-ss", start.toFixed(4),
            "-i", mediaPath,
            "-t", dur.toFixed(4),
            "-c:v", "libx264", "-crf", "12", "-preset", "fast", "-pix_fmt", "yuv420p"
        ];
        if (probe.hasAudio) {
            args.push("-c:a", "aac", "-b:a", "192k");
        } else {
            args.push("-an");
        }
        args.push("-movflags", "+faststart", outMp4);
        return runExecFile(config.ffmpegPath, args, 180000).then(function () {
            return probeMedia(outMp4);
        });
    });
}

function uploadVideoToComfyUI(localPath, baseUrl) {
    var target = (baseUrl || config.comfyUrl) + "/api/upload/image";
    var filename = path.basename(localPath);
    var fileBytes = fs.readFileSync(localPath);
    var boundary = "----BEN3Cutout" + Date.now().toString(16);
    var body = Buffer.concat([
        Buffer.from("--" + boundary + '\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n'),
        Buffer.from("--" + boundary + '\r\nContent-Disposition: form-data; name="subfolder"\r\n\r\npremiere_staging\r\n'),
        Buffer.from("--" + boundary + '\r\nContent-Disposition: form-data; name="image"; filename="' + filename + '"\r\nContent-Type: video/mp4\r\n\r\n'),
        fileBytes,
        Buffer.from("\r\n--" + boundary + "--\r\n")
    ]);
    return httpRequest(target, {
        method: "POST",
        headers: {
            "Content-Type": "multipart/form-data; boundary=" + boundary,
            "Content-Length": body.length
        },
        timeout: 180000
    }, body).then(function (res) {
        if (res.statusCode !== 200) {
            throw new Error("Upload failed (HTTP " + res.statusCode + ")");
        }
        var data = JSON.parse(res.body.toString("utf8"));
        return data.subfolder ? (data.subfolder + "/" + data.name) : data.name;
    });
}

function buildWorkflowPrompt(uploadedRef, outputPrefix, userSettings) {
    var s = Object.assign({}, config.defaults, userSettings || {});
    var isAlpha = s.background === "alpha";
    return {
        "1": { "class_type": "LoadVideo", "inputs": { "file": uploadedRef } },
        "2": {
            "class_type": "BEN3ModelLoader",
            "inputs": { "checkpoint": s.checkpoint, "precision": s.precision, "image_size": parseInt(s.image_size, 10) || 1024 }
        },
        "3": {
            "class_type": "BEN3RemoveVideoBackground",
            "inputs": {
                "ben3_model": ["2", 0],
                "video": ["1", 0],
                "background": s.background,
                "background_color": s.background_color || "#00FF00",
                "hypothesis": s.hypothesis || "auto (classifier)",
                "batch_size": Math.max(1, parseInt(s.batch_size, 10) || 1),
                "temporal_smoothing": Math.min(0.95, Math.max(0, parseFloat(s.temporal_smoothing) || 0)),
                "mask_threshold": 0.0,
                "mask_offset": parseInt(s.mask_offset, 10) || 0,
                "mask_blur": Math.max(0, parseInt(s.mask_blur, 10) || 0),
                "invert_mask": false
            }
        },
        "4": {
            "class_type": "SaveVideo",
            "inputs": {
                "video": ["3", 0],
                "filename_prefix": outputPrefix,
                "format": isAlpha ? "mov" : "mp4",
                "codec": isAlpha ? "prores" : "h264"
            }
        }
    };
}

function queueAndWait(promptObj, baseUrl, onProgress, durationSec) {
    var base = baseUrl || config.comfyUrl;
    var payload = Buffer.from(JSON.stringify({ prompt: promptObj, client_id: "premiere-ben3-" + Date.now() }));
    var t0 = Date.now();
    var estTotal = Math.max(6, Math.round((durationSec || 2) * 5.2));

    return httpRequest(base + "/api/prompt", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": payload.length },
        timeout: 30000
    }, payload).then(function (res) {
        if (res.statusCode !== 200) {
            throw new Error("Engine rejected job (HTTP " + res.statusCode + ")");
        }
        var data = JSON.parse(res.body.toString("utf8"));
        var promptId = data.prompt_id;

        return new Promise(function (resolve, reject) {
            var poll = function () {
                httpRequest(base + "/api/history/" + promptId, { timeout: 10000 }).then(function (hr) {
                    var hist = JSON.parse(hr.body.toString("utf8"));
                    if (hist[promptId]) {
                        var entry = hist[promptId];
                        var st = entry.status || {};
                        if (st.status_str === "error") {
                            var msg = "Processing failed on GPU.";
                            try {
                                var msgs = st.messages || [];
                                for (var i = 0; i < msgs.length; i++) {
                                    if (msgs[i][0] === "execution_error" && msgs[i][1] && msgs[i][1].exception_message) {
                                        msg = msgs[i][1].exception_message.trim().slice(0, 180);
                                        break;
                                    }
                                }
                            } catch (e) {}
                            reject(new Error(msg));
                            return;
                        }
                        var saveOut = (entry.outputs || {})["4"] || {};
                        var list = saveOut.images || saveOut.videos || [];
                        if (!list.length) {
                            reject(new Error("Engine returned no video file."));
                            return;
                        }
                        var item = list[0];
                        resolve({
                            elapsedSec: Math.round((Date.now() - t0) / 100) / 10,
                            rawPath: path.join(config.outputDir, item.subfolder || "", item.filename)
                        });
                        return;
                    }
                    var elapsed = (Date.now() - t0) / 1000;
                    if (elapsed > 900) {
                        reject(new Error("Timed out after 15 minutes."));
                        return;
                    }
                    var ratio = Math.min(0.95, elapsed / estTotal);
                    var pct = 0.34 + ratio * 0.56;
                    var secTxt = Math.floor(elapsed) + "s";
                    var label = elapsed < estTotal * 0.85
                        ? ("Removing background… " + secTxt)
                        : ("Saving video… " + secTxt);
                    if (onProgress) { onProgress(label, pct); }
                    setTimeout(poll, 650);
                }).catch(function () {
                    // Brief poll retry on transient connection blip
                    setTimeout(poll, 1000);
                });
            };
            setTimeout(poll, 500);
        });
    });
}

function runFullPipeline(params, onProgress) {
    var mediaPath = params.mediaPath;
    var startSec = parseFloat(params.sourceIn) || 0;
    var durationSec = parseFloat(params.duration) || 0;
    var settings = Object.assign({}, config.defaults, params.settings || {});
    var isAlpha = settings.background === "alpha";
    var ext = isAlpha ? ".mov" : ".mp4";
    var suffix = sanitizeSuffix(settings.suffix || "_noBG");
    var rawBase = path.basename(params.clipName || mediaPath, path.extname(params.clipName || mediaPath));
    var safeBase = sanitizeName(rawBase);
    var stamp = Date.now().toString().slice(-6);
    var stagedMp4 = path.join(config.stagingDir, safeBase + "_" + stamp + ".mp4");
    var tempPrefix = "video/_bgcutout_tmp_" + stamp;
    var destDir = resolveOutputDir(params.projectDir, mediaPath);

    ensureDir(config.stagingDir);
    ensureDir(config.outputVideoDir);
    ensureDir(destDir);

    function emit(msg, pct) {
        if (typeof onProgress === "function") {
            onProgress({ message: msg, progress: pct });
        }
    }

    var trimDone = false;
    var serverReady = false;
    emit("Preparing clip…", 0.08);

    var trimPromise = trimSegment(mediaPath, startSec, durationSec, stagedMp4).then(function (probe) {
        trimDone = true;
        if (!serverReady) { emit("Starting engine…", 0.22); }
        return probe;
    });

    var serverPromise = ensureServerRunning(function (sec) {
        if (trimDone) { emit("Starting engine… " + sec + "s", 0.24); }
    }).then(function (srv) {
        serverReady = true;
        return srv;
    });

    var jobResult = null;
    var finalPath = "";

    return Promise.all([trimPromise, serverPromise]).then(function () {
        emit("Uploading clip…", 0.30);
        return uploadVideoToComfyUI(stagedMp4, config.comfyUrl);
    }).then(function (uploadedRef) {
        emit("Removing background…", 0.35);
        var promptObj = buildWorkflowPrompt(uploadedRef, tempPrefix, settings);
        return queueAndWait(promptObj, config.comfyUrl, emit, durationSec);
    }).then(function (job) {
        jobResult = job;
        emit("Saving to BG Cutouts…", 0.94);
        finalPath = uniqueOutputPath(destDir, safeBase, suffix, ext);
        // Move out of ComfyUI's output folder so it never pollutes it (safe across drives).
        moveFileSafe(job.rawPath, finalPath);
        return probeMedia(finalPath);
    }).then(function (outProbe) {
        try { if (fs.existsSync(stagedMp4)) { fs.unlinkSync(stagedMp4); } } catch (e) {}
        return {
            filePath: finalPath,
            fileName: path.basename(finalPath),
            outputDir: destDir,
            elapsedSec: jobResult.elapsedSec,
            probe: outProbe
        };
    }).catch(function (err) {
        try { if (fs.existsSync(stagedMp4)) { fs.unlinkSync(stagedMp4); } } catch (e) {}
        if (jobResult && jobResult.rawPath && fs.existsSync(jobResult.rawPath)) {
            try { fs.unlinkSync(jobResult.rawPath); } catch (e) {}
        }
        throw err;
    });
}

function revealInExplorer(filePath) {
    if (!filePath || !fs.existsSync(filePath)) { return false; }
    var child = cp.spawn("explorer.exe", ["/select," + filePath], { detached: true, stdio: "ignore" });
    child.unref();
    return true;
}

function clearTempFiles() {
    var removed = 0;
    [config.stagingDir, config.previewDir].forEach(function (dir) {
        if (!fs.existsSync(dir)) { return; }
        fs.readdirSync(dir).forEach(function (name) {
            var full = path.join(dir, name);
            try {
                if (fs.statSync(full).isFile()) {
                    fs.unlinkSync(full);
                    removed++;
                }
            } catch (e) {}
        });
    });
    return removed;
}

module.exports = {
    config: config,
    checkServer: checkServer,
    startComfyUISilent: startComfyUISilent,
    ensureServerRunning: ensureServerRunning,
    probeMedia: probeMedia,
    runFullPipeline: runFullPipeline,
    revealInExplorer: revealInExplorer,
    clearTempFiles: clearTempFiles
};
