/**
 * Content-script helper (Hadi's Claude, #196). After the extension updates or reloads, an old content script
 * keeps running but `runtime.sendMessage` throws "Extension context invalidated" synchronously, so a `.catch()`
 * on its return value never runs. This turns both that and async rejections into a result object.
 * Never throws. Result: the background's reply, or { ok: false, error: "invalidated" | "failed" }.
 */
// A global on purpose, like protocol.js: content scripts share it by load order.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
var PLANUMN_SAFE = {
  isInvalidated(err) {
    return /context invalidated/i.test(String(err?.message ?? err));
  },
  async send(ext, message) {
    try {
      return await ext.runtime.sendMessage(message);
    } catch (err) {
      return { ok: false, error: PLANUMN_SAFE.isInvalidated(err) ? "invalidated" : "failed" };
    }
  },
  /** The extension's version, or null when the context is gone. */
  version(ext) {
    try {
      return ext.runtime.getManifest().version;
    } catch {
      return null;
    }
  },
};
