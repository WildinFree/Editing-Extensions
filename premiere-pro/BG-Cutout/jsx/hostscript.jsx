/**
 * BEN3 Cutout v2.0 - ExtendScript bridge for Adobe Premiere Pro 2025.
 * Strict ES3 syntax. Focus: reliable selection read + Media Pool import.
 */

function _ben3_esc(str) {
    if (str === null || str === undefined) { return ""; }
    return String(str)
        .replace(/\\/g, "\\\\")
        .replace(/"/g, '\\"')
        .replace(/\r/g, "\\r")
        .replace(/\n/g, "\\n")
        .replace(/\t/g, "\\t");
}

function _ben3_json(val) {
    if (val === null || val === undefined) { return "null"; }
    var t = typeof val;
    if (t === "number") { return isFinite(val) ? String(val) : "null"; }
    if (t === "boolean") { return val ? "true" : "false"; }
    if (t === "string") { return '"' + _ben3_esc(val) + '"'; }
    if (val instanceof Array) {
        var arr = [];
        for (var i = 0; i < val.length; i++) { arr.push(_ben3_json(val[i])); }
        return "[" + arr.join(",") + "]";
    }
    if (t === "object") {
        var parts = [];
        for (var k in val) {
            if (val.hasOwnProperty(k)) { parts.push('"' + _ben3_esc(k) + '":' + _ben3_json(val[k])); }
        }
        return "{" + parts.join(",") + "}";
    }
    return "null";
}

function _ben3_err(msg) {
    return _ben3_json({ ok: false, error: String(msg) });
}

function _ben3_findOrCreateBin(binName) {
    var root = app.project.rootItem;
    for (var i = 0; i < root.children.numItems; i++) {
        var child = root.children[i];
        if (child && child.type === ProjectItemType.BIN && child.name === binName) {
            return child;
        }
    }
    return root.createBin(binName);
}

function _ben3_findItemByPath(container, targetPath) {
    var norm = targetPath.replace(/\//g, "\\").toLowerCase();
    for (var i = 0; i < container.children.numItems; i++) {
        var item = container.children[i];
        if (!item) { continue; }
        if (item.type === ProjectItemType.BIN) {
            var found = _ben3_findItemByPath(item, targetPath);
            if (found) { return found; }
        } else if (item.getMediaPath) {
            try {
                var p = item.getMediaPath();
                if (p && p.replace(/\//g, "\\").toLowerCase() === norm) { return item; }
            } catch (e) {}
        }
    }
    return null;
}

/**
 * Find the currently selected clip in the Project Panel (Media Pool).
 */
function ben3_getProjectSelection() {
    try {
        if (!app.project) { return _ben3_err("No project open."); }
        if (typeof app.getProjectViewIDs === "function") {
            var viewIDs = app.getProjectViewIDs();
            if (viewIDs && viewIDs.length > 0) {
                for (var v = 0; v < viewIDs.length; v++) {
                    var sel = app.getProjectViewSelection(viewIDs[v]);
                    if (sel && sel.length > 0) {
                        for (var i = 0; i < sel.length; i++) {
                            var item = sel[i];
                            if (item && item.type !== ProjectItemType.BIN && item.getMediaPath) {
                                var p = "";
                                try { p = item.getMediaPath(); } catch (pe) {}
                                if (p && p !== "") {
                                    return _ben3_json({
                                        ok: true,
                                        source: "pool",
                                        clipName: item.name,
                                        mediaPath: p,
                                        sourceIn: 0,
                                        duration: 0
                                    });
                                }
                            }
                        }
                    }
                }
            }
        }
        return _ben3_err("No clip selected in Media Pool.");
    } catch (err) {
        return _ben3_err("Media Pool read error: " + err.toString());
    }
}

/**
 * Find the first selected video clip on the active timeline.
 */
function ben3_getTimelineSelection() {
    try {
        if (!app.project || !app.project.activeSequence) {
            return _ben3_err("No active sequence.");
        }
        var seq = app.project.activeSequence;
        var chosen = null;
        var sel = null;
        try { sel = seq.getSelection(); } catch (se) {}
        if (sel && sel.length > 0) {
            for (var i = 0; i < sel.length; i++) {
                var c = sel[i];
                if (c && c.projectItem && c.projectItem.getMediaPath && c.mediaType !== "Audio") {
                    var cp = "";
                    try { cp = c.projectItem.getMediaPath(); } catch (cpe) {}
                    if (cp && cp !== "") { chosen = c; break; }
                }
            }
        }
        // Fallback: scan tracks for isSelected()
        if (!chosen) {
            for (var t = seq.videoTracks.numTracks - 1; t >= 0; t--) {
                var tr = seq.videoTracks[t];
                for (var j = 0; j < tr.clips.numItems; j++) {
                    var tc = tr.clips[j];
                    if (tc && tc.isSelected && tc.isSelected() && tc.projectItem && tc.projectItem.getMediaPath) {
                        var tp = "";
                        try { tp = tc.projectItem.getMediaPath(); } catch (tpe) {}
                        if (tp && tp !== "") { chosen = tc; break; }
                    }
                }
                if (chosen) { break; }
            }
        }
        if (chosen) {
            var p = chosen.projectItem.getMediaPath();
            var sIn = chosen.inPoint ? chosen.inPoint.seconds : 0;
            var sOut = chosen.outPoint ? chosen.outPoint.seconds : 0;
            var dur = sOut > sIn ? (sOut - sIn) : 0;
            return _ben3_json({
                ok: true,
                source: "timeline",
                clipName: chosen.name,
                mediaPath: p,
                sourceIn: sIn,
                duration: dur
            });
        }
        return _ben3_err("No video clip selected on timeline.");
    } catch (err) {
        return _ben3_err("Timeline read error: " + err.toString());
    }
}

/**
 * Return the folder containing the active Premiere Pro project file (.prproj).
 */
function ben3_getProjectDir() {
    try {
        if (!app.project || !app.project.path || app.project.path === "") {
            return _ben3_json({ ok: false, error: "Project not saved yet." });
        }
        var f = new File(app.project.path);
        var dir = (f.parent && f.parent.fsName) ? f.parent.fsName : "";
        if (!dir) {
            return _ben3_json({ ok: false, error: "Could not resolve project folder." });
        }
        return _ben3_json({ ok: true, projectDir: dir, projectName: f.name || "" });
    } catch (err) {
        return _ben3_err("Project path error: " + err.toString());
    }
}

/**
 * Import the processed clip into the "BG Cutouts" bin in the Media Pool.
 */
function ben3_importToPool(filePath) {
    try {
        if (!app.project) {
            return _ben3_err("No project open in Premiere Pro.");
        }
        var binName = "BG Cutouts";
        var bin = _ben3_findOrCreateBin(binName);
        var existing = _ben3_findItemByPath(bin, filePath);
        if (existing) {
            return _ben3_json({ ok: true, binName: binName, itemName: existing.name });
        }
        var imported = app.project.importFiles([filePath], true, bin, false);
        if (!imported) {
            return _ben3_err("Premiere could not import: " + filePath);
        }
        var item = _ben3_findItemByPath(bin, filePath);
        return _ben3_json({
            ok: true,
            binName: binName,
            itemName: item ? item.name : filePath.replace(/^.*[\\\/]/, "")
        });
    } catch (err) {
        return _ben3_err("Import error: " + err.toString());
    }
}

function ben3_ping() {
    return _ben3_json({ ok: true, version: app.version || "" });
}
