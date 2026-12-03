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

  const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const MAX_CACHE_ENTRIES = 300;
  const MAX_MEANINGS = 6;
  const MAX_SYNONYMS = 6;

  const memoryCache = new Map();
  const inflightLookups = new Map();

  /**
   * Normalize a raw word token for dictionary lookup and storage keys.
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
   * Generate ordered lemmatization candidates for English inflected words.
   * Does not include the input word itself.
   *
   * @param {string} rawWord
   * @returns {string[]}
   */
  function getLemmaCandidates(rawWord) {
    const w = normalizeWord(rawWord);
    if (!w || w.length < 3) return [];

    const candidates = [];
    const seen = new Set([w]);
    const isConsonant = (ch) => /^[bcdfghjklmnpqrstvwxyz]$/.test(ch);

    function add(candidate) {
      if (!candidate || candidate.length < 2) return;
      if (!seen.has(candidate)) {
        seen.add(candidate);
        candidates.push(candidate);
      }
    }

    // Possessives
    if (w.endsWith("'s") && w.length > 3) {
      add(w.slice(0, -2));
    }
    if (w.endsWith("s'") && w.length > 3) {
      add(w.slice(0, -1));
      add(w.slice(0, -2));
    }

    // Plurals / 3rd-person singular (-ies, -ves, -es, -s)
    if (w.endsWith("ies") && w.length > 4) {
      add(w.slice(0, -3) + "y");
    }
    if (w.endsWith("ves") && w.length > 4) {
      add(w.slice(0, -3) + "fe");
      add(w.slice(0, -3) + "f");
    }
    if (w.endsWith("es") && w.length > 3) {
      if (/(?:ses|xes|zes|ches|shes|oes)$/.test(w)) {
        add(w.slice(0, -2));
      }
      add(w.slice(0, -1));
      add(w.slice(0, -2));
    }
    if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is") && w.length > 3) {
      add(w.slice(0, -1));
    }

    // Past tense (-ied, -ed)
    if (w.endsWith("ied") && w.length > 4) {
      add(w.slice(0, -3) + "y");
    }
    if (w.endsWith("ed") && w.length > 3) {
      const stem = w.slice(0, -2);
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
        add(stem.slice(0, -1));
      }
      if (/[aeiou][bcdfghjklmnpqrstvwxyz]$/.test(stem) && !/[aeiou]{2}[bcdfghjklmnpqrstvwxyz]$/.test(stem)) {
        add(stem + "e");
        add(stem);
      } else {
        add(stem);
        add(stem + "e");
      }
    }

    // Present participle / gerund (-ing)
    if (w.endsWith("ing") && w.length > 4) {
      const stem = w.slice(0, -3);
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
        add(stem.slice(0, -1));
      }
      if (/[aeiou][bcdfghjklmnpqrstvwxyz]$/.test(stem) && !/[aeiou]{2}[bcdfghjklmnpqrstvwxyz]$/.test(stem) && !/[ywx]$/.test(stem)) {
        add(stem + "e");
        add(stem);
      } else {
        add(stem);
        add(stem + "e");
      }
    }

    // Comparatives / superlatives (-ier, -iest, -er, -est)
    if (w.endsWith("ier") && w.length > 4) {
      add(w.slice(0, -3) + "y");
    }
    if (w.endsWith("iest") && w.length > 5) {
      add(w.slice(0, -4) + "y");
    }
    if (w.endsWith("er") && w.length > 4) {
      const stem = w.slice(0, -2);
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
        add(stem.slice(0, -1));
      }
      add(stem);
      add(stem + "e");
    }
    if (w.endsWith("est") && w.length > 5) {
      const stem = w.slice(0, -3);
      if (stem.length >= 3 && stem[stem.length - 1] === stem[stem.length - 2] && isConsonant(stem[stem.length - 1])) {
        add(stem.slice(0, -1));
      }
      add(stem);
      add(stem + "e");
    }

    // Adverbs (-ily, -ly)
    if (w.endsWith("ily") && w.length > 4) {
      add(w.slice(0, -3) + "y");
    }
    if (w.endsWith("ly") && w.length > 4) {
      add(w.slice(0, -2));
      add(w.slice(0, -2) + "le");
    }

    return candidates;
  }

  /**
   * Strip HTML tags and decode common entities from Wiktionary strings.
   *
   * @param {string} html
   * @returns {string}
   */
  function stripHtml(html) {
    if (typeof html !== "string" || !html) return "";
    return html
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&#(\d+);/g, (_, num) => {
        const code = Number.parseInt(num, 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : "";
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const code = Number.parseInt(hex, 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : "";
      })
      .replace(/\s+/g, " ")
      .replace(/\s+([,.;:!?])/g, "$1")
      .trim();
  }

  function normalizeAudioUrl(url) {
    if (typeof url !== "string") return "";
    const trimmed = url.trim();
    if (!trimmed) return "";
    if (trimmed.startsWith("//")) return "https:" + trimmed;
    return trimmed;
  }

  /**
   * Parse response payload from https://api.dictionaryapi.dev/api/v2/entries/en/<word>
   *
   * @param {Array<Object>} json
   * @param {string} [fallbackWord]
   * @returns {{ word: string, phonetic: string, audioUrl: string, meanings: Array<Object> } | null}
   */
  function parseDictionaryApiResponse(json, fallbackWord) {
    if (!Array.isArray(json) || json.length === 0) return null;

    let word = "";
    let phonetic = "";
    let audioUrl = "";
    const meanings = [];
    const seenDefs = new Set();

    for (const entry of json) {
      if (!entry || typeof entry !== "object") continue;
      if (!word && entry.word) {
        word = String(entry.word).trim();
      }
      if (!phonetic && typeof entry.phonetic === "string" && entry.phonetic.trim()) {
        phonetic = entry.phonetic.trim();
      }

      if (Array.isArray(entry.phonetics)) {
        for (const p of entry.phonetics) {
          if (!p || typeof p !== "object") continue;
          if (!phonetic && typeof p.text === "string" && p.text.trim()) {
            phonetic = p.text.trim();
          }
          const candidateAudio = normalizeAudioUrl(p.audio);
          if (candidateAudio && (!audioUrl || /-us\b/i.test(candidateAudio))) {
            audioUrl = candidateAudio;
          }
        }
      }

      if (Array.isArray(entry.meanings)) {
        for (const m of entry.meanings) {
          if (!m || typeof m !== "object") continue;
          const partOfSpeech = typeof m.partOfSpeech === "string" ? m.partOfSpeech.trim().toLowerCase() : "";
          const groupSynonyms = Array.isArray(m.synonyms) ? m.synonyms : [];

          if (!Array.isArray(m.definitions)) continue;
          for (const d of m.definitions) {
            if (!d || typeof d !== "object" || !d.definition) continue;
            const definition = String(d.definition).trim();
            if (!definition) continue;

            const dedupeKey = `${partOfSpeech}::${definition.toLowerCase()}`;
            if (seenDefs.has(dedupeKey)) continue;
            seenDefs.add(dedupeKey);

            const defSynonyms = Array.isArray(d.synonyms) ? d.synonyms : [];
            const synonyms = Array.from(
              new Set(
                defSynonyms
                  .concat(groupSynonyms)
                  .map((s) => (typeof s === "string" ? s.trim() : ""))
                  .filter(Boolean)
              )
            ).slice(0, MAX_SYNONYMS);

            meanings.push({
              partOfSpeech,
              definition,
              example: typeof d.example === "string" ? d.example.trim() : "",
              synonyms,
            });

            if (meanings.length >= MAX_MEANINGS) break;
          }
          if (meanings.length >= MAX_MEANINGS) break;
        }
      }
    }

    if (meanings.length === 0) return null;

    return {
      word: word || normalizeWord(fallbackWord) || String(fallbackWord || ""),
      phonetic,
      audioUrl,
      meanings,
    };
  }

  /**
   * Parse response payload from https://en.wiktionary.org/api/rest_v1/page/definition/<word>
   *
   * @param {Object} json
   * @param {string} [word]
   * @returns {{ word: string, phonetic: string, audioUrl: string, meanings: Array<Object> } | null}
   */
  function parseWiktionaryResponse(json, word) {
    if (!json || typeof json !== "object" || Array.isArray(json)) return null;

    let sections = Array.isArray(json.en) ? json.en : null;
    if (!sections) {
      for (const value of Object.values(json)) {
        if (Array.isArray(value) && value.some((s) => s && s.language === "English")) {
          sections = value.filter((s) => s && s.language === "English");
          break;
        }
      }
    }

    if (!Array.isArray(sections) || sections.length === 0) return null;

    const meanings = [];
    const seenDefs = new Set();

    for (const sec of sections) {
      if (!sec || typeof sec !== "object") continue;
      const partOfSpeech = typeof sec.partOfSpeech === "string" ? sec.partOfSpeech.trim().toLowerCase() : "";
      if (!Array.isArray(sec.definitions)) continue;

      for (const d of sec.definitions) {
        if (!d || typeof d !== "object" || !d.definition) continue;
        const definition = stripHtml(String(d.definition));
        if (!definition) continue;

        const dedupeKey = `${partOfSpeech}::${definition.toLowerCase()}`;
        if (seenDefs.has(dedupeKey)) continue;
        seenDefs.add(dedupeKey);

        let example = "";
        if (Array.isArray(d.examples) && d.examples.length > 0) {
          example = stripHtml(String(d.examples[0] || ""));
        } else if (Array.isArray(d.parsedExamples) && d.parsedExamples.length > 0 && d.parsedExamples[0]) {
          example = stripHtml(String(d.parsedExamples[0].example || ""));
        }

        meanings.push({
          partOfSpeech,
          definition,
          example,
          synonyms: [],
        });

        if (meanings.length >= MAX_MEANINGS) break;
      }

      if (meanings.length >= MAX_MEANINGS) break;
    }

    if (meanings.length === 0) return null;

    return {
      word: normalizeWord(word) || String(word || ""),
      phonetic: "",
      audioUrl: "",
      meanings,
    };
  }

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
    if (!hasChromeStorage()) return Promise.resolve({});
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
    if (!hasChromeStorage()) return Promise.resolve();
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

  async function getSettings() {
    try {
      const res = await storageGet(STORAGE_KEYS.SETTINGS);
      return sanitizeSettings(res[STORAGE_KEYS.SETTINGS]);
    } catch (_) {
      return Object.assign({}, DEFAULT_SETTINGS);
    }
  }

  async function updateSettings(partial) {
    const current = await getSettings();
    const next = sanitizeSettings(Object.assign({}, current, partial || {}));
    await storageSet({ [STORAGE_KEYS.SETTINGS]: next });
    return next;
  }

  async function getVocab() {
    try {
      const res = await storageGet(STORAGE_KEYS.VOCAB);
      return Array.isArray(res[STORAGE_KEYS.VOCAB]) ? res[STORAGE_KEYS.VOCAB] : [];
    } catch (_) {
      return [];
    }
  }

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

  async function readCachedWord(word) {
    const mem = memoryCache.get(word);
    if (mem && Date.now() - mem.cachedAt < CACHE_TTL_MS) {
      return mem.data;
    }
    if (mem) {
      memoryCache.delete(word);
    }

    try {
      const res = await storageGet(STORAGE_KEYS.CACHE);
      const cache = res[STORAGE_KEYS.CACHE];
      if (!cache || typeof cache !== "object") return null;
      const entry = cache[word];
      if (!entry || !entry.data) return null;
      if (typeof entry.cachedAt === "number" && Date.now() - entry.cachedAt >= CACHE_TTL_MS) {
        return null;
      }
      memoryCache.set(word, { data: entry.data, cachedAt: entry.cachedAt || Date.now() });
      return entry.data;
    } catch (_) {
      return null;
    }
  }

  async function writeCachedWord(word, data) {
    const now = Date.now();
    memoryCache.set(word, { data, cachedAt: now });

    try {
      const res = await storageGet(STORAGE_KEYS.CACHE);
      const cache = res[STORAGE_KEYS.CACHE] && typeof res[STORAGE_KEYS.CACHE] === "object"
        ? Object.assign({}, res[STORAGE_KEYS.CACHE])
        : {};

      cache[word] = { data, cachedAt: now };

      const keys = Object.keys(cache);
      if (keys.length > MAX_CACHE_ENTRIES) {
        keys.sort((a, b) => (cache[a]?.cachedAt || 0) - (cache[b]?.cachedAt || 0));
        const excess = keys.length - MAX_CACHE_ENTRIES;
        for (let i = 0; i < excess; i++) {
          delete cache[keys[i]];
        }
      }

      await storageSet({ [STORAGE_KEYS.CACHE]: cache });
    } catch (_) {
      // Cache persistence failure is non-fatal
    }
  }

  async function fetchDictionaryApi(word) {
    const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`;
    const response = await fetch(url);
    if (response.status === 404) {
      return { status: "not_found", data: null };
    }
    if (!response.ok) {
      throw new Error(`Dictionary API error (${response.status})`);
    }
    const json = await response.json();
    const parsed = parseDictionaryApiResponse(json, word);
    return parsed ? { status: "found", data: parsed } : { status: "not_found", data: null };
  }

  async function fetchWiktionary(word) {
    const url = `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`;
    const response = await fetch(url);
    if (response.status === 404) {
      return { status: "not_found", data: null };
    }
    if (!response.ok) {
      throw new Error(`Wiktionary API error (${response.status})`);
    }
    const json = await response.json();
    const parsed = parseWiktionaryResponse(json, word);
    return parsed ? { status: "found", data: parsed } : { status: "not_found", data: null };
  }

  /**
   * Look up a word with normalization, caching, DictionaryAPI + lemmatization,
   * and Wiktionary REST API fallback.
   *
   * @param {string} rawWord
   * @returns {Promise<{ ok: true, data: Object } | { ok: false, error: string }>}
   */
  async function lookupWord(rawWord) {
    const word = normalizeWord(rawWord);
    if (!word) {
      return { ok: false, error: "No valid word selected." };
    }

    const cached = await readCachedWord(word);
    if (cached) {
      return { ok: true, data: cached };
    }

    if (inflightLookups.has(word)) {
      return inflightLookups.get(word);
    }

    const task = (async () => {
      let hadNetworkError = false;
      const lemmas = getLemmaCandidates(word).slice(0, 6);
      const terms = [word, ...lemmas];

      for (const term of terms) {
        try {
          const result = await fetchDictionaryApi(term);
          if (result.status === "found" && result.data) {
            await writeCachedWord(word, result.data);
            return { ok: true, data: result.data };
          }
        } catch (_) {
          hadNetworkError = true;
        }
      }

      const wikiTerms = [word, ...lemmas.slice(0, 2)];
      for (const term of wikiTerms) {
        try {
          const result = await fetchWiktionary(term);
          if (result.status === "found" && result.data) {
            await writeCachedWord(word, result.data);
            return { ok: true, data: result.data };
          }
        } catch (_) {
          hadNetworkError = true;
        }
      }

      if (hadNetworkError) {
        return {
          ok: false,
          error: "Could not reach dictionary service. Check your internet connection.",
        };
      }

      return {
        ok: false,
        error: `No definition found for "${word}".`,
      };
    })();

    inflightLookups.set(word, task);
    try {
      return await task;
    } finally {
      inflightLookups.delete(word);
    }
  }

  async function handleMessage(message) {
    if (!message || typeof message !== "object") {
      return { ok: false, error: "Invalid message payload." };
    }

    switch (message.type) {
      case "LOOKUP_WORD":
        return await lookupWord(message.word);

      case "SAVE_WORD":
        await saveWord(message.entry);
        return { ok: true };

      case "REMOVE_WORD":
        await removeWord(message.word);
        return { ok: true };

      case "GET_VOCAB": {
        const vocab = await getVocab();
        return { ok: true, vocab };
      }

      case "GET_SETTINGS": {
        const settings = await getSettings();
        return { ok: true, settings };
      }

      case "UPDATE_SETTINGS": {
        const settings = await updateSettings(message.settings);
        return { ok: true, settings };
      }

      default:
        return { ok: false, error: `Unknown message type: ${String(message.type)}` };
    }
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      handleMessage(message)
        .then((res) => sendResponse(res))
        .catch((err) => {
          sendResponse({
            ok: false,
            error: err && err.message ? err.message : "Unexpected service worker error.",
          });
        });
      return true;
    });
  }

  const api = {
    DEFAULT_SETTINGS,
    STORAGE_KEYS,
    normalizeWord,
    getLemmaCandidates,
    stripHtml,
    parseDictionaryApiResponse,
    parseWiktionaryResponse,
    sanitizeSettings,
    lookupWord,
    handleMessage,
  };

  if (root && typeof root === "object") {
    root.SubLens = root.SubLens || {};
    root.SubLens.ServiceWorker = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
