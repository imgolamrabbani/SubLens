(function () {
  "use strict";

  var DEFAULT_SETTINGS = {
    enabled: true,
    autoPause: true,
    triggerMode: "click",
    overlayMode: true
  };

  var state = {
    settings: Object.assign({}, DEFAULT_SETTINGS),
    vocab: [],
    searchQuery: "",
    activeTab: "controls"
  };

  var toastTimer = null;

  var els = {
    statusPill: document.getElementById("status-pill"),
    statusPillLabel: document.getElementById("status-pill-label"),
    tabControls: document.getElementById("tab-controls"),
    tabVocab: document.getElementById("tab-vocab"),
    panelControls: document.getElementById("panel-controls"),
    panelVocab: document.getElementById("panel-vocab"),
    vocabCountBadge: document.getElementById("vocab-count-badge"),
    toggleEnabled: document.getElementById("toggle-enabled"),
    toggleAutopause: document.getElementById("toggle-autopause"),
    toggleOverlay: document.getElementById("toggle-overlay"),
    triggerClick: document.getElementById("trigger-click"),
    triggerHover: document.getElementById("trigger-hover"),
    vocabSearch: document.getElementById("vocab-search"),
    vocabSearchClear: document.getElementById("vocab-search-clear"),
    vocabList: document.getElementById("vocab-list"),
    vocabEmpty: document.getElementById("vocab-empty"),
    emptyTitle: document.getElementById("empty-title"),
    emptySubtitle: document.getElementById("empty-subtitle"),
    exportTsv: document.getElementById("export-tsv"),
    exportCsv: document.getElementById("export-csv"),
    toast: document.getElementById("toast")
  };

  function sendMessage(message) {
    return new Promise(function (resolve) {
      if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) {
        resolve({ ok: false, error: "Extension runtime unavailable" });
        return;
      }
      try {
        chrome.runtime.sendMessage(message, function (response) {
          if (chrome.runtime.lastError) {
            resolve({ ok: false, error: chrome.runtime.lastError.message });
            return;
          }
          resolve(response || { ok: false, error: "Empty response" });
        });
      } catch (err) {
        resolve({ ok: false, error: err && err.message ? err.message : "Message failed" });
      }
    });
  }

  function showToast(message) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.hidden = false;
    if (toastTimer) {
      clearTimeout(toastTimer);
    }
    toastTimer = setTimeout(function () {
      els.toast.hidden = true;
    }, 2000);
  }

  function normalizeSettings(raw) {
    var src = raw && typeof raw === "object" ? raw : {};
    return {
      enabled: typeof src.enabled === "boolean" ? src.enabled : DEFAULT_SETTINGS.enabled,
      autoPause: typeof src.autoPause === "boolean" ? src.autoPause : DEFAULT_SETTINGS.autoPause,
      triggerMode: src.triggerMode === "hover" ? "hover" : "click",
      overlayMode: typeof src.overlayMode === "boolean" ? src.overlayMode : DEFAULT_SETTINGS.overlayMode
    };
  }

  function renderSettings() {
    var s = state.settings;

    els.toggleEnabled.checked = s.enabled;
    els.toggleAutopause.checked = s.autoPause;
    els.toggleOverlay.checked = s.overlayMode;

    els.statusPill.classList.toggle("is-active", s.enabled);
    els.statusPill.setAttribute("aria-pressed", String(s.enabled));
    els.statusPillLabel.textContent = s.enabled ? "Active" : "Paused";

    var isClick = s.triggerMode === "click";
    els.triggerClick.classList.toggle("is-active", isClick);
    els.triggerClick.setAttribute("aria-pressed", String(isClick));
    els.triggerHover.classList.toggle("is-active", !isClick);
    els.triggerHover.setAttribute("aria-pressed", String(!isClick));
  }

  function formatDate(isoOrTs) {
    if (!isoOrTs) return "";
    var date = new Date(isoOrTs);
    if (Number.isNaN(date.getTime())) return "";
    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric"
    });
  }

  function extractHost(url) {
    if (!url) return "";
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch (_err) {
      return "";
    }
  }

  function getFilteredVocab() {
    var q = state.searchQuery.trim().toLowerCase();
    if (!q) return state.vocab;
    return state.vocab.filter(function (item) {
      var word = (item.word || "").toLowerCase();
      var def = (item.definition || "").toLowerCase();
      var ctx = (item.context || "").toLowerCase();
      return word.indexOf(q) !== -1 || def.indexOf(q) !== -1 || ctx.indexOf(q) !== -1;
    });
  }

  function createDeleteIcon() {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");

    var p1 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p1.setAttribute("d", "M3 6H21");
    p1.setAttribute("stroke", "currentColor");
    p1.setAttribute("stroke-width", "2");
    p1.setAttribute("stroke-linecap", "round");

    var p2 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p2.setAttribute("d", "M8 6V4C8 3.44772 8.44772 3 9 3H15C15.5523 3 16 3.44772 16 4V6");
    p2.setAttribute("stroke", "currentColor");
    p2.setAttribute("stroke-width", "2");

    var p3 = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p3.setAttribute("d", "M6 6L7 20C7 20.5523 7.44772 21 8 21H16C16.5523 21 17 20.5523 17 20L18 6");
    p3.setAttribute("stroke", "currentColor");
    p3.setAttribute("stroke-width", "2");
    p3.setAttribute("stroke-linejoin", "round");

    svg.appendChild(p1);
    svg.appendChild(p2);
    svg.appendChild(p3);
    return svg;
  }

  function buildVocabCard(entry) {
    var card = document.createElement("article");
    card.className = "vocab-card";

    var header = document.createElement("div");
    header.className = "vocab-card-header";

    var wordGroup = document.createElement("div");
    wordGroup.className = "vocab-word-group";

    var wordEl = document.createElement("span");
    wordEl.className = "vocab-word";
    wordEl.textContent = entry.word || "";
    wordGroup.appendChild(wordEl);

    if (entry.phonetic) {
      var phoneticEl = document.createElement("span");
      phoneticEl.className = "vocab-phonetic";
      phoneticEl.textContent = entry.phonetic;
      wordGroup.appendChild(phoneticEl);
    }

    if (entry.partOfSpeech) {
      var posEl = document.createElement("span");
      posEl.className = "vocab-pos";
      posEl.textContent = entry.partOfSpeech;
      wordGroup.appendChild(posEl);
    }

    var deleteBtn = document.createElement("button");
    deleteBtn.className = "vocab-delete-btn";
    deleteBtn.type = "button";
    deleteBtn.title = "Remove word";
    deleteBtn.setAttribute("aria-label", "Remove " + (entry.word || "word"));
    deleteBtn.appendChild(createDeleteIcon());
    deleteBtn.addEventListener("click", function () {
      handleRemoveWord(entry.word);
    });

    header.appendChild(wordGroup);
    header.appendChild(deleteBtn);
    card.appendChild(header);

    if (entry.definition) {
      var defEl = document.createElement("p");
      defEl.className = "vocab-def";
      defEl.textContent = entry.definition;
      card.appendChild(defEl);
    }

    if (entry.context) {
      var ctxEl = document.createElement("p");
      ctxEl.className = "vocab-context";
      ctxEl.textContent = '"' + entry.context + '"';
      card.appendChild(ctxEl);
    }

    var host = extractHost(entry.url);
    var savedDate = formatDate(entry.savedAt);
    if (host || savedDate) {
      var metaEl = document.createElement("div");
      metaEl.className = "vocab-meta";

      var hostSpan = document.createElement("span");
      hostSpan.textContent = host;
      metaEl.appendChild(hostSpan);

      var dateSpan = document.createElement("span");
      dateSpan.textContent = savedDate;
      metaEl.appendChild(dateSpan);

      card.appendChild(metaEl);
    }

    return card;
  }

  function renderVocab() {
    var totalCount = state.vocab.length;
    els.vocabCountBadge.textContent = String(totalCount);

    var hasVocab = totalCount > 0;
    els.exportTsv.disabled = !hasVocab;
    els.exportCsv.disabled = !hasVocab;
    els.vocabSearchClear.hidden = state.searchQuery.length === 0;

    var filtered = getFilteredVocab();
    els.vocabList.textContent = "";

    if (filtered.length === 0) {
      els.vocabEmpty.hidden = false;
      if (hasVocab && state.searchQuery.trim() !== "") {
        els.emptyTitle.textContent = "No matching words";
        els.emptySubtitle.textContent = "Try a different keyword for your word, definition, or subtitle context.";
      } else {
        els.emptyTitle.textContent = "No saved words yet";
        els.emptySubtitle.textContent = "Click a subtitle word while watching a video and tap the bookmark icon to build your deck.";
      }
      return;
    }

    els.vocabEmpty.hidden = true;
    var fragment = document.createDocumentFragment();
    for (var i = 0; i < filtered.length; i += 1) {
      fragment.appendChild(buildVocabCard(filtered[i]));
    }
    els.vocabList.appendChild(fragment);
  }

  function setActiveTab(tabName) {
    state.activeTab = tabName;
    var isControls = tabName === "controls";

    els.tabControls.classList.toggle("is-active", isControls);
    els.tabControls.setAttribute("aria-selected", String(isControls));
    els.panelControls.hidden = !isControls;
    els.panelControls.classList.toggle("is-active", isControls);

    els.tabVocab.classList.toggle("is-active", !isControls);
    els.tabVocab.setAttribute("aria-selected", String(!isControls));
    els.panelVocab.hidden = isControls;
    els.panelVocab.classList.toggle("is-active", !isControls);
  }

  async function persistSettings(patch) {
    var nextSettings = normalizeSettings(Object.assign({}, state.settings, patch));
    state.settings = nextSettings;
    renderSettings();

    var res = await sendMessage({
      type: "UPDATE_SETTINGS",
      settings: nextSettings
    });

    if (res && res.ok && res.settings) {
      state.settings = normalizeSettings(res.settings);
      renderSettings();
    } else if (!res || !res.ok) {
      showToast("Could not save settings");
    }
  }

  async function handleRemoveWord(word) {
    if (!word) return;
    var res = await sendMessage({ type: "REMOVE_WORD", word: word });
    if (res && res.ok) {
      state.vocab = state.vocab.filter(function (item) {
        return (item.word || "").toLowerCase() !== String(word).toLowerCase();
      });
      renderVocab();
      showToast('Removed "' + word + '"');
    } else {
      showToast("Failed to remove word");
    }
  }

  function cleanTsvField(value) {
    return String(value == null ? "" : value)
      .replace(/[\t\r\n]+/g, " ")
      .trim();
  }

  function escapeCsvField(value) {
    var text = String(value == null ? "" : value).replace(/\r\n/g, "\n");
    if (/[",\n]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }

  function triggerDownload(filename, mimeType, content) {
    var blob = new Blob([content], { type: mimeType });
    var url = URL.createObjectURL(blob);
    var anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1000);
  }

  function exportVocabulary(format) {
    if (!state.vocab.length) return;
    var dateStamp = new Date().toISOString().slice(0, 10);

    if (format === "tsv") {
      // Anki-friendly tab-separated format (no header row by default so Anki imports cards directly)
      var tsvLines = state.vocab.map(function (entry) {
        var backParts = [];
        if (entry.phonetic) backParts.push(entry.phonetic);
        if (entry.partOfSpeech) backParts.push("[" + entry.partOfSpeech + "]");
        if (entry.definition) backParts.push(entry.definition);
        var meaning = backParts.join(" ");

        return [
          cleanTsvField(entry.word),
          cleanTsvField(meaning),
          cleanTsvField(entry.context),
          cleanTsvField(entry.phonetic),
          cleanTsvField(entry.partOfSpeech),
          cleanTsvField(entry.definition),
          cleanTsvField(entry.url)
        ].join("\t");
      });
      triggerDownload("sublens-anki-" + dateStamp + ".tsv", "text/tab-separated-values;charset=utf-8", tsvLines.join("\n"));
      showToast("Exported " + state.vocab.length + " words as TSV");
      return;
    }

    var csvHeader = ["word", "phonetic", "partOfSpeech", "definition", "context", "url", "savedAt"].join(",");
    var csvRows = state.vocab.map(function (entry) {
      return [
        escapeCsvField(entry.word),
        escapeCsvField(entry.phonetic),
        escapeCsvField(entry.partOfSpeech),
        escapeCsvField(entry.definition),
        escapeCsvField(entry.context),
        escapeCsvField(entry.url),
        escapeCsvField(entry.savedAt)
      ].join(",");
    });
    var csvContent = "\uFEFF" + [csvHeader].concat(csvRows).join("\n");
    triggerDownload("sublens-vocab-" + dateStamp + ".csv", "text/csv;charset=utf-8", csvContent);
    showToast("Exported " + state.vocab.length + " words as CSV");
  }

  async function loadInitialData() {
    var results = await Promise.all([
      sendMessage({ type: "GET_SETTINGS" }),
      sendMessage({ type: "GET_VOCAB" })
    ]);

    var settingsRes = results[0];
    var vocabRes = results[1];

    if (settingsRes && settingsRes.ok && settingsRes.settings) {
      state.settings = normalizeSettings(settingsRes.settings);
    }
    if (vocabRes && vocabRes.ok && Array.isArray(vocabRes.vocab)) {
      state.vocab = vocabRes.vocab;
    }

    renderSettings();
    renderVocab();
  }

  function bindEvents() {
    els.statusPill.addEventListener("click", function () {
      persistSettings({ enabled: !state.settings.enabled });
    });

    els.tabControls.addEventListener("click", function () {
      setActiveTab("controls");
    });

    els.tabVocab.addEventListener("click", function () {
      setActiveTab("vocab");
    });

    els.toggleEnabled.addEventListener("change", function () {
      persistSettings({ enabled: els.toggleEnabled.checked });
    });

    els.toggleAutopause.addEventListener("change", function () {
      persistSettings({ autoPause: els.toggleAutopause.checked });
    });

    els.toggleOverlay.addEventListener("change", function () {
      persistSettings({ overlayMode: els.toggleOverlay.checked });
    });

    els.triggerClick.addEventListener("click", function () {
      if (state.settings.triggerMode !== "click") {
        persistSettings({ triggerMode: "click" });
      }
    });

    els.triggerHover.addEventListener("click", function () {
      if (state.settings.triggerMode !== "hover") {
        persistSettings({ triggerMode: "hover" });
      }
    });

    els.vocabSearch.addEventListener("input", function () {
      state.searchQuery = els.vocabSearch.value;
      renderVocab();
    });

    els.vocabSearchClear.addEventListener("click", function () {
      state.searchQuery = "";
      els.vocabSearch.value = "";
      els.vocabSearch.focus();
      renderVocab();
    });

    els.exportTsv.addEventListener("click", function () {
      exportVocabulary("tsv");
    });

    els.exportCsv.addEventListener("click", function () {
      exportVocabulary("csv");
    });

    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(function (changes, areaName) {
        if (areaName !== "local") return;
        var keys = Object.keys(changes || {});
        var hasRelevantChange = keys.some(function (key) {
          return key.toLowerCase().indexOf("cache") === -1;
        });
        if (hasRelevantChange) {
          loadInitialData();
        }
      });
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    bindEvents();
    renderSettings();
    renderVocab();
    loadInitialData();
  });
})();
