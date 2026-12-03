(function (root) {
  "use strict";

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    autoPause: true,
    triggerMode: "click",
    overlayMode: true,
  });

  const STORAGE_KEYS = Object.freeze({
    SETTINGS: "sublens_settings",
    VOCAB: "sublens_vocab",
    CACHE: "sublens_cache",
  });

  /**
   * Normalize a raw subtitle token into a clean dictionary lookup key.
   * Lowercases, normalizes smart quotes/apostrophes, strips leading and trailing
   * punctuation/quotes/symbols, and preserves internal apostrophes and hyphens.
   *
   * @param {string} raw
   * @returns {string}
   */
  function normalizeWord(raw) {
    if (typeof raw !== "string") return "";
    let cleaned = raw
      .trim()
      .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
      .replace(/[\u201C\u201D\u201E\u2033]/g, '"')
      .toLowerCase();

    cleaned = cleaned.replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, "");
    return cleaned;
  }

  /**
   * Merge partial settings with defaults and coerce field types.
   *
   * @param {Object} [input]
   * @returns {{ enabled: boolean, autoPause: boolean, triggerMode: "click" | "hover", overlayMode: boolean }}
   */
  function sanitizeSettings(input) {
    const src = input && typeof input === "object" ? input : {};
    return {
      enabled: typeof src.enabled === "boolean" ? src.enabled : DEFAULT_SETTINGS.enabled,
      autoPause: typeof src.autoPause === "boolean" ? src.autoPause : DEFAULT_SETTINGS.autoPause,
      triggerMode: src.triggerMode === "hover" ? "hover" : "click",
      overlayMode: typeof src.overlayMode === "boolean" ? src.overlayMode : DEFAULT_SETTINGS.overlayMode,
    };
  }

  function hasChromeStorage() {
    return typeof chrome !== "undefined" && Boolean(chrome.storage && chrome.storage.local);
  }

  function storageGet(key) {
    if (!hasChromeStorage()) {
      return Promise.resolve({});
    }
    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.get(key, (result) => {
          if (chrome.runtime && chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          resolve(result || {});
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  function storageSet(items) {
    if (!hasChromeStorage()) {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      try {
        chrome.storage.local.set(items, () => {
          if (chrome.runtime && chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          resolve();
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Read extension settings from chrome.storage.local, falling back to defaults.
   *
   * @returns {Promise<{ enabled: boolean, autoPause: boolean, triggerMode: "click" | "hover", overlayMode: boolean }>}
   */
  async function getSettings() {
    try {
      const result = await storageGet(STORAGE_KEYS.SETTINGS);
      return sanitizeSettings(result[STORAGE_KEYS.SETTINGS]);
    } catch (_) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  /**
   * Persist partial or full settings to chrome.storage.local.
   *
   * @param {Object} partialSettings
   * @returns {Promise<{ enabled: boolean, autoPause: boolean, triggerMode: "click" | "hover", overlayMode: boolean }>}
   */
  async function saveSettings(partialSettings) {
    const current = await getSettings();
    const next = sanitizeSettings(Object.assign({}, current, partialSettings || {}));
    await storageSet({ [STORAGE_KEYS.SETTINGS]: next });
    return next;
  }

  /**
   * Read saved vocabulary list from chrome.storage.local.
   *
   * @returns {Promise<Array<Object>>}
   */
  async function getVocab() {
    try {
      const result = await storageGet(STORAGE_KEYS.VOCAB);
      const list = result[STORAGE_KEYS.VOCAB];
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  }

  /**
   * Save or update a vocabulary entry (deduplicated by normalized word, newest first).
   *
   * @param {Object} entry
   * @returns {Promise<Array<Object>>}
   */
  async function saveWord(entry) {
    const rawWord = entry && entry.word ? String(entry.word) : "";
    const normalized = normalizeWord(rawWord) || rawWord.trim().toLowerCase();
    if (!normalized) {
      throw new Error("Cannot save an empty word.");
    }

    const sanitizedEntry = {
      word: normalized,
      phonetic: entry && entry.phonetic ? String(entry.phonetic) : "",
      partOfSpeech: entry && entry.partOfSpeech ? String(entry.partOfSpeech) : "",
      definition: entry && entry.definition ? String(entry.definition) : "",
      context: entry && entry.context ? String(entry.context) : "",
      url: entry && entry.url ? String(entry.url) : "",
      savedAt: entry && typeof entry.savedAt === "number" ? entry.savedAt : Date.now(),
    };

    const vocab = await getVocab();
    const filtered = vocab.filter((item) => {
      const key = item && item.word ? normalizeWord(item.word) || String(item.word).toLowerCase() : "";
      return key !== normalized;
    });
    const next = [sanitizedEntry, ...filtered];
    await storageSet({ [STORAGE_KEYS.VOCAB]: next });
    return next;
  }

  /**
   * Remove a saved vocabulary entry by word.
   *
   * @param {string} word
   * @returns {Promise<Array<Object>>}
   */
  async function removeWord(word) {
    const normalized = normalizeWord(word) || String(word || "").trim().toLowerCase();
    const vocab = await getVocab();
    if (!normalized) return vocab;
    const next = vocab.filter((item) => {
      const key = item && item.word ? normalizeWord(item.word) || String(item.word).toLowerCase() : "";
      return key !== normalized;
    });
    await storageSet({ [STORAGE_KEYS.VOCAB]: next });
    return next;
  }

  /**
   * Send a runtime message to the background service worker.
   *
   * @param {Object} message
   * @returns {Promise<any>}
   */
  function sendMessage(message) {
    if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) {
      return Promise.reject(new Error("Extension runtime is unavailable."));
    }
    return new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            reject(new Error(chrome.runtime.lastError.message));
            return;
          }
          resolve(response);
        });
      } catch (err) {
        reject(err);
      }
    });
  }

  const api = {
    DEFAULT_SETTINGS,
    STORAGE_KEYS,
    normalizeWord,
    sanitizeSettings,
    getSettings,
    saveSettings,
    getVocab,
    saveWord,
    removeWord,
    sendMessage,
  };

  if (typeof window !== "undefined") {
    window.SubLens = window.SubLens || {};
    window.SubLens.Storage = api;
  }
  if (root && typeof root === "object") {
    root.SubLens = root.SubLens || {};
    root.SubLens.Storage = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
