/**
 * Minimal Adobe CEP CSInterface wrapper for BEN3 Cutout.
 * Uses window.__adobe_cep__ directly when hosted inside Premiere Pro,
 * and falls back gracefully when previewed in a regular browser.
 */
(function (global) {
    "use strict";

    function CSInterface() {
        this._cep = global.__adobe_cep__ || null;
    }

    CSInterface.THEME_COLOR_CHANGED_EVENT = "com.adobe.csxs.events.ThemeColorChanged";

    CSInterface.prototype.isHosted = function () {
        return !!this._cep;
    };

    CSInterface.prototype.evalScript = function (script, callback) {
        if (!this._cep) {
            if (typeof callback === "function") {
                callback(JSON.stringify({ ok: false, error: "Not running inside Premiere Pro." }));
            }
            return;
        }
        this._cep.evalScript(script, callback || function () {});
    };

    CSInterface.prototype.getHostEnvironment = function () {
        if (!this._cep) {
            return null;
        }
        try {
            return JSON.parse(this._cep.getHostEnvironment());
        } catch (e) {
            return null;
        }
    };

    CSInterface.prototype.addEventListener = function (type, listener) {
        if (!this._cep) {
            return;
        }
        this._cep.addEventListener(type, listener);
    };

    CSInterface.prototype.getSystemPath = function (pathType) {
        if (!this._cep) {
            return "";
        }
        return this._cep.getSystemPath(pathType);
    };

    CSInterface.prototype.openURLInDefaultBrowser = function (url) {
        if (this._cep && typeof this._cep.openURLInDefaultBrowser === "function") {
            this._cep.openURLInDefaultBrowser(url);
        } else {
            global.open(url, "_blank");
        }
    };

    CSInterface.SystemPath = {
        EXTENSION: "extension",
        USER_DATA: "userData",
        COMMON_FILES: "commonFiles"
    };

    global.CSInterface = CSInterface;
})(window);
