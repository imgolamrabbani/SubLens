(function (global) {
  "use strict";

  const SubLens = (global.SubLens = global.SubLens || {});

  const DEFAULT_SETTINGS = {
    enabled: true,
    autoPause: true,
    triggerMode: "click",
    overlayMode: true
  };

  if (typeof chrome === "undefined" || !chrome.runtime || typeof document === "undefined") {
    return;
  }

  if (global.__sublensContentInitialized) {
    return;
  }
  global.__sublensContentInitialized = true;

  let currentSettings = Object.assign({}, DEFAULT_SETTINGS);
  let activeLookupToken = 0;
  const savedWordsSet = new Set();

  function normalizeWord(raw) {
    if (typeof raw !== "string") return "";
    const cleaned = raw
      .trim()
      .replace(/[’‘]/g, "'")
      .toLowerCase()
      .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
    if (
      SubLens.Storage &&
      typeof SubLens.Storage.normalizeWord === "function"
    ) {
      return SubLens.Storage.normalizeWord(cleaned);
    }
    return cleaned;
  }

  function sendRuntimeMessage(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(response || { ok: false, error: "Empty response from background." });
        });
      } catch (err) {
        resolve({ ok: false, error: err && err.message ? err.message : String(err) });
      }
    });
  }

  function updateSavedWordsFromList(vocab) {
    savedWordsSet.clear();
    if (!Array.isArray(vocab)) return;
    for (const entry of vocab) {
      if (entry && entry.word) {
        const norm = normalizeWord(entry.word);
        if (norm) savedWordsSet.add(norm);
      }
    }
  }

  function isWordSaved(word) {
    const norm = normalizeWord(word);
    return norm ? savedWordsSet.has(norm) : false;
  }

  function applySettings(nextSettings) {
    const Detector = SubLens.SubtitleDetector;
    const TooltipUI = SubLens.TooltipUI;
    const prevEnabled = currentSettings.enabled;

    currentSettings = Object.assign({}, DEFAULT_SETTINGS, nextSettings || {});

    if (!Detector) return;

    if (!prevEnabled && currentSettings.enabled) {
      Detector.start(currentSettings, handleWordInteract);
    } else if (prevEnabled && !currentSettings.enabled) {
      Detector.stop();
      if (TooltipUI && typeof TooltipUI.hide === "function") {
        TooltipUI.hide();
      }
      Detector.resumeActiveVideo();
    } else if (currentSettings.enabled) {
      Detector.updateOptions(currentSettings);
    }
  }

  async function handleWordInteract({ word, context, rect }) {
    const Detector = SubLens.SubtitleDetector;
    const TooltipUI = SubLens.TooltipUI;
    if (!TooltipUI || !word) return;

    const lookupToken = ++activeLookupToken;

    if (currentSettings.autoPause && Detector) {
      Detector.pauseActiveVideo();
    }

    TooltipUI.showLoading(word, rect);

    const [lookupRes, vocabRes] = await Promise.all([
      sendRuntimeMessage({ type: "LOOKUP_WORD", word }),
      sendRuntimeMessage({ type: "GET_VOCAB" })
    ]);

    if (lookupToken !== activeLookupToken) {
      return;
    }

    if (vocabRes && vocabRes.ok && Array.isArray(vocabRes.vocab)) {
      updateSavedWordsFromList(vocabRes.vocab);
    }

    if (lookupRes && lookupRes.ok && lookupRes.data) {
      const saved =
        isWordSaved(lookupRes.data.word) || isWordSaved(word);
      TooltipUI.showDefinition(lookupRes.data, context || "", rect, saved);
    } else {
      const errorMsg =
        (lookupRes && lookupRes.error) || `No definition found for "${word}".`;
      TooltipUI.showError(word, errorMsg, rect);
    }
  }

  function wireTooltipCallbacks() {
    const TooltipUI = SubLens.TooltipUI;
    const Detector = SubLens.SubtitleDetector;
    if (!TooltipUI) return;

    if (typeof TooltipUI.onClose === "function") {
      TooltipUI.onClose(() => {
        activeLookupToken += 1;
        if (currentSettings.autoPause && Detector) {
          Detector.resumeActiveVideo();
        }
      });
    }

    if (typeof TooltipUI.onSaveToggle === "function") {
      TooltipUI.onSaveToggle(async (data, context, nextSavedState) => {
        if (!data || !data.word) return;
        const normWord = normalizeWord(data.word);
        const shouldSave =
          typeof nextSavedState === "boolean"
            ? nextSavedState
            : !savedWordsSet.has(normWord);

        if (shouldSave) {
          const firstMeaning =
            Array.isArray(data.meanings) && data.meanings.length > 0
              ? data.meanings[0]
              : {};
          const entry = {
            word: normWord || data.word,
            phonetic: data.phonetic || "",
            partOfSpeech: firstMeaning.partOfSpeech || "",
            definition: firstMeaning.definition || "",
            context: context || "",
            url: global.location ? global.location.href : "",
            savedAt: Date.now()
          };

          const res = await sendRuntimeMessage({ type: "SAVE_WORD", entry });
          if (res && res.ok && normWord) {
            savedWordsSet.add(normWord);
          } else if (typeof TooltipUI.setSaved === "function") {
            TooltipUI.setSaved(false);
          }
        } else {
          const res = await sendRuntimeMessage({
            type: "REMOVE_WORD",
            word: normWord || data.word
          });
          if (res && res.ok && normWord) {
            savedWordsSet.delete(normWord);
          } else if (typeof TooltipUI.setSaved === "function") {
            TooltipUI.setSaved(true);
          }
        }
      });
    }

    if (typeof TooltipUI.onSynonymClick === "function") {
      TooltipUI.onSynonymClick((synonym, context, pillRect) => {
        const clean = normalizeWord(synonym);
        if (clean) {
          handleWordInteract({ word: clean, context: context || "", rect: pillRect });
        }
      });
    }
  }

  async function init() {
    wireTooltipCallbacks();

    const [settingsRes, vocabRes] = await Promise.all([
      sendRuntimeMessage({ type: "GET_SETTINGS" }),
      sendRuntimeMessage({ type: "GET_VOCAB" })
    ]);

    if (vocabRes && vocabRes.ok && Array.isArray(vocabRes.vocab)) {
      updateSavedWordsFromList(vocabRes.vocab);
    }

    let initialSettings = DEFAULT_SETTINGS;
    if (settingsRes && settingsRes.ok && settingsRes.settings) {
      initialSettings = Object.assign({}, DEFAULT_SETTINGS, settingsRes.settings);
    } else if (
      SubLens.Storage &&
      typeof SubLens.Storage.getSettings === "function"
    ) {
      try {
        const stored = await SubLens.Storage.getSettings();
        initialSettings = Object.assign({}, DEFAULT_SETTINGS, stored);
      } catch (_) {
        initialSettings = DEFAULT_SETTINGS;
      }
    }

    currentSettings = initialSettings;
    if (currentSettings.enabled && SubLens.SubtitleDetector) {
      SubLens.SubtitleDetector.start(currentSettings, handleWordInteract);
    }

    if (chrome.storage && chrome.storage.onChanged) {
      const storageKeys = (SubLens.Storage && SubLens.Storage.STORAGE_KEYS) || {};
      const settingsKey = storageKeys.SETTINGS || "sublens_settings";
      const vocabKey = storageKeys.VOCAB || "sublens_vocab";

      chrome.storage.onChanged.addListener(async (changes, areaName) => {
        if (areaName !== "local" || !changes) return;

        if (Object.prototype.hasOwnProperty.call(changes, settingsKey)) {
          const next = changes[settingsKey].newValue;
          if (next && typeof next === "object") {
            applySettings(next);
          } else {
            const res = await sendRuntimeMessage({ type: "GET_SETTINGS" });
            applySettings(res && res.ok && res.settings ? res.settings : DEFAULT_SETTINGS);
          }
        }

        if (Object.prototype.hasOwnProperty.call(changes, vocabKey)) {
          const nextVocab = changes[vocabKey].newValue;
          if (Array.isArray(nextVocab)) {
            updateSavedWordsFromList(nextVocab);
          } else {
            const res = await sendRuntimeMessage({ type: "GET_VOCAB" });
            if (res && res.ok && Array.isArray(res.vocab)) {
              updateSavedWordsFromList(res.vocab);
            }
          }
        }
      });
    }

    if (chrome.runtime && chrome.runtime.onMessage) {
      chrome.runtime.onMessage.addListener((message) => {
        if (!message || typeof message !== "object") return;
        if (
          (message.type === "SETTINGS_UPDATED" ||
            message.type === "UPDATE_SETTINGS") &&
          message.settings
        ) {
          applySettings(message.settings);
        }
      });
    }
  }

  init();
})(typeof window !== "undefined" ? window : globalThis);
