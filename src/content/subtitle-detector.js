(function (global) {
  "use strict";

  const SubLens = (global.SubLens = global.SubLens || {});

  const STYLE_ID = "sublens-word-styles";
  const OVERLAY_CLASS = "sublens-native-overlay";
  const OVERLAY_ID = "sublens-native-overlay";
  const TOOLTIP_HOST_ID = "sublens-tooltip-host";
  const WORD_CLASS = "sublens-word";
  const BRIDGE_SOURCE = "sublens-page-bridge";
  const ISOLATED_SOURCE = "sublens-isolated";
  const HOVER_DELAY_MS = 250;
  const HOVER_THROTTLE_MS = 40;
  const MAX_NETWORK_TRACKS = 10;
  const STATIC_TITLE_MAX_MS = 15000;

  const SUBTITLE_SELECTORS = [
    // YouTube / Netflix
    ".ytp-caption-segment",
    ".captions-text",
    ".caption-window",
    ".player-timedtext",
    ".player-timedtext-text-container",
    // JWPlayer
    ".jw-captions",
    ".jw-text-track-display",
    ".jw-text-track-cue",
    // Video.js
    ".vjs-text-track-display",
    ".vjs-text-track-cue",
    ".vjs-text-track-cue > div",
    // ArtPlayer
    ".art-subtitle",
    ".art-subtitle-line",
    // DPlayer
    ".dplayer-subtitle",
    ".dplayer-subtitle-item",
    // FluidPlayer
    ".fluid_subtitles_container",
    ".fluid_subtitle_line",
    ".fluid_subtitles",
    // Flowplayer
    ".fp-captions",
    ".fp-subtitle",
    ".fp-cue",
    // Clappr
    ".clappr-closed-captions",
    ".clappr-subtitle",
    ".closed-captions-container",
    "[data-cc-container]",
    // Bitmovin
    ".bmpui-ui-subtitle-overlay",
    ".bmpui-ui-subtitle-label",
    ".bitmovinplayer-subtitle",
    // Vidstack
    "media-captions",
    ".vds-captions",
    ".vds-caption-cue",
    '[data-part="captions"]',
    '[data-part="cue"]',
    '[part="captions"]',
    '[part="cue"]',
    // Shaka Player
    ".shaka-text-container",
    ".shaka-text-wrapper",
    // Plyr
    ".plyr__captions",
    ".plyr__caption",
    // Plex
    '[class*="Subtitles-"]',
    '[data-testid="subtitles"]',
    ".libjass-subs",
    ".ASS-box",
    // Jellyfin
    ".videoSubtitles",
    ".subtitles-container",
    ".subtitlesInner",
    ".htmlVideoPlayer-subtitles",
    // Crunchyroll
    ".vilos-subtitles",
    '[data-testid="vilos-subtitles"]',
    ".ASS-container",
    // Generic & other cue containers
    ".mejs__captions-layer",
    ".mejs__captions-text",
    ".xgplayer-texttrack",
    ".op-subtitles",
    '[data-purpose="captions-cue-text"]',
    '[class*="text-track" i]',
    '[class*="timedtext" i]',
    '[class*="cue-text" i]',
    '[class*="subtitle" i]',
    '[class*="caption" i]'
  ];
  const SUBTITLE_SELECTOR = SUBTITLE_SELECTORS.join(", ");

  const IGNORED_ANCESTOR_SELECTOR = [
    `#${TOOLTIP_HOST_ID}`,
    `#${OVERLAY_ID}`,
    `.${OVERLAY_CLASS}`,
    "script",
    "style",
    "noscript",
    "svg",
    "textarea",
    "input",
    "select",
    "option",
    "button",
    "a",
    "label",
    '[contenteditable="true"]',
    '[role="button"]',
    '[role="menuitem"]',
    '[role="menuitemcheckbox"]',
    '[role="menuitemradio"]',
    '[role="switch"]',
    '[role="tab"]',
    '[role="menu"]',
    '[role="slider"]',
    '[role="progressbar"]',
    '[role="tablist"]',
    '[role="dialog"]',
    '[role="tooltip"]',
    ".ytp-chrome-bottom",
    ".ytp-chrome-top",
    ".ytp-settings-menu",
    ".vjs-control-bar",
    ".vjs-menu",
    ".jw-controlbar",
    ".jw-settings-menu",
    ".art-bottom",
    ".art-settings",
    ".dplayer-controller",
    ".dplayer-setting",
    ".plyr__controls",
    ".plyr__menu",
    ".shaka-controls-container",
    ".shaka-settings-menu",
    ".bmpui-ui-controlbar",
    ".bmpui-ui-settings-panel",
    ".vds-controls",
    ".vds-menu",
    '[class*="control-bar" i]',
    '[class*="controlbar" i]',
    '[class*="settings-menu" i]'
  ].join(", ");

  const NEGATIVE_KEYWORD_REGEX =
    /\b(control|toolbar|chrome|seek|scrub|progress|timeline|volume|mute|quality|setting|menu|popup|modal|tooltip|share|embed|watermark|logo|brand|header|badge|toast|notification|ad-|ads-|banner|chat|comment|danmaku)\b/i;

  const TIMESTAMP_OR_RATIO_REGEX =
    /^\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*\/\s*\d{1,2}:\d{2}(?::\d{2})?)?\s*$/;
  const TELEMETRY_UNIT_REGEX =
    /^\s*\d+(?:\.\d+)?\s*(?:x|fps|kbps|mbps|hz|%)\s*$/i;
  const RESOLUTION_REGEX = /^\s*(?:144|240|360|480|720|1080|1440|2160|4k|8k)p?\s*$/i;

  const DEFAULT_OPTIONS = {
    enabled: true,
    autoPause: true,
    triggerMode: "click",
    overlayMode: true
  };

  // Match letter + combining mark sequences including internal apostrophes.
  const WORD_REGEX = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
  const HAS_LETTER_REGEX = /\p{L}/u;

  function normalizeWordLocal(raw) {
    if (typeof raw !== "string") return "";
    const normalized = raw
      .trim()
      .replace(/[’‘]/g, "'")
      .toLowerCase()
      .replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, "");
    if (
      SubLens.Storage &&
      typeof SubLens.Storage.normalizeWord === "function"
    ) {
      return SubLens.Storage.normalizeWord(normalized);
    }
    return normalized;
  }

  /**
   * Splits a subtitle string into ordered word and separator tokens,
   * preserving exact whitespace, combining marks, and punctuation.
   */
  function tokenizeText(text) {
    if (typeof text !== "string" || text.length === 0) {
      return [];
    }

    const tokens = [];
    let lastIndex = 0;
    WORD_REGEX.lastIndex = 0;

    let match;
    while ((match = WORD_REGEX.exec(text)) !== null) {
      if (match.index > lastIndex) {
        tokens.push({
          type: "separator",
          text: text.slice(lastIndex, match.index)
        });
      }

      const rawWord = match[0];
      const word = normalizeWordLocal(rawWord);
      if (word) {
        tokens.push({
          type: "word",
          text: rawWord,
          word
        });
      } else {
        tokens.push({
          type: "separator",
          text: rawWord
        });
      }

      lastIndex = match.index + rawWord.length;
    }

    if (lastIndex < text.length) {
      tokens.push({
        type: "separator",
        text: text.slice(lastIndex)
      });
    }

    return tokens;
  }

  /**
   * Pure false-positive text & metadata filter for spatial subtitle detection.
   * Returns true if the candidate should be REJECTED (control, timestamp, telemetry, long block).
   */
  function isLikelyControlOrTimestamp(text, attrsText) {
    if (typeof text !== "string") return true;
    const collapsed = text.replace(/\s+/g, " ").trim();
    if (!collapsed || collapsed.length > 320) return true;

    if (
      TIMESTAMP_OR_RATIO_REGEX.test(collapsed) ||
      TELEMETRY_UNIT_REGEX.test(collapsed) ||
      RESOLUTION_REGEX.test(collapsed)
    ) {
      return true;
    }

    if (!HAS_LETTER_REGEX.test(collapsed)) return true;

    const words = collapsed.split(/\s+/).filter(Boolean);
    if (words.length > 45) return true;

    if (
      typeof attrsText === "string" &&
      attrsText &&
      !/(?:subtitle|caption|timedtext)/i.test(attrsText) &&
      NEGATIVE_KEYWORD_REGEX.test(attrsText)
    ) {
      return true;
    }

    return false;
  }

  /**
   * Pure spatial scoring function for candidate subtitle boxes overlapping a video rect.
   */
  function scoreSpatialCandidate(metrics) {
    if (!metrics || !metrics.elRect || !metrics.vRect) return -100;
    const {
      elRect,
      vRect,
      textAlign = "",
      flexCentered = false,
      textShadow = "none",
      webkitTextStrokeWidth = "0px",
      bgAlpha = 0,
      fontSize = 0,
      isDynamic = false,
      ariaLive = false,
      matchedSelector = false
    } = metrics;

    if (elRect.width <= 0 || elRect.height <= 0 || vRect.width <= 0 || vRect.height <= 0) {
      return -100;
    }

    const overlapX = Math.max(
      0,
      Math.min(elRect.right, vRect.right) - Math.max(elRect.left, vRect.left)
    );
    const overlapY = Math.max(
      0,
      Math.min(elRect.bottom, vRect.bottom) - Math.max(elRect.top, vRect.top)
    );

    if (overlapY <= 0 || overlapX / elRect.width < 0.5) return -100;
    if (elRect.width > 0.98 * vRect.width || elRect.height > 0.4 * vRect.height) {
      return -100;
    }

    const cy = elRect.top + elRect.height / 2;
    const relY = (cy - vRect.top) / vRect.height;

    const inBottom45 = relY >= 0.55 && relY <= 1.02;
    const inTop20 = relY >= -0.02 && relY <= 0.2;
    if (!inBottom45 && !inTop20 && !matchedSelector) {
      return -100;
    }

    let score = 0;
    if (inBottom45) score += 3;
    else if (inTop20) score += 2;

    const dx = Math.abs(
      elRect.left + elRect.width / 2 - (vRect.left + vRect.width / 2)
    );
    if (dx <= 0.25 * vRect.width || textAlign === "center" || flexCentered) {
      score += 2;
    }

    const hasTreatment =
      (textShadow && textShadow !== "none") ||
      (webkitTextStrokeWidth && webkitTextStrokeWidth !== "0px") ||
      bgAlpha >= 0.2;
    if (hasTreatment) {
      score += 2;
    }

    if (
      fontSize >= 12 &&
      fontSize <= Math.max(42, vRect.height * 0.1) &&
      fontSize >= vRect.height * 0.018
    ) {
      score += 2;
    }

    if (isDynamic || ariaLive) {
      score += 1;
    }

    if (cy > vRect.bottom - 36 && !hasTreatment) {
      score -= 2;
    }

    return score;
  }

  function decodeHtmlEntities(str) {
    return str
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&nbsp;/gi, " ");
  }

  function cleanCueText(rawText) {
    if (typeof rawText !== "string") return "";
    const stripped = rawText
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "");
    return decodeHtmlEntities(stripped).trim();
  }

  function createWordFragment(doc, text) {
    const tokens = tokenizeText(text);
    const fragment = doc.createDocumentFragment();

    for (const token of tokens) {
      if (token.type === "word") {
        const span = doc.createElement("span");
        span.className = WORD_CLASS;
        span.dataset.word = token.word;
        span.dataset.sublensTokenized = "1";
        span.textContent = token.text;
        fragment.appendChild(span);
      } else {
        fragment.appendChild(doc.createTextNode(token.text));
      }
    }

    return fragment;
  }

  function parseAlpha(colorStr) {
    if (!colorStr || colorStr === "transparent") return 0;
    const rgbaMatch = colorStr.match(
      /rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+(?:\s*,\s*([\d.]+))?\s*\)/i
    );
    if (rgbaMatch) {
      return rgbaMatch[1] !== undefined ? parseFloat(rgbaMatch[1]) : 1;
    }
    return 1;
  }

  // Runtime state
  let isRunning = false;
  let options = Object.assign({}, DEFAULT_OPTIONS);
  let interactCallback = null;
  let hoverTimer = null;
  let hoveredElement = null;
  let lastHoverCheckAt = 0;
  let pendingClick = null;

  let mutationRafId = null;
  let networkRafId = null;
  let resizeRafId = null;
  let visibleVideosCache = null;
  let visibleVideosCacheAt = 0;

  let observedRoots = new WeakSet();
  const activeObservers = new Map(); // Document | ShadowRoot -> MutationObserver
  const pendingMutationRoots = new Set();
  const mutatedAtMap = new WeakMap();
  const staticTextTracker = new WeakMap();
  let staticBlacklist = new WeakSet();

  const pausedBySubLens = new Set();
  const hiddenTracks = new Set();
  const trackedVideos = new Map(); // video -> { overlayEl, containerEl, prevPosition, modifiedPosition, lastNetworkCueKey, cleanupTrackListeners }
  let listenedTracks = new WeakSet();

  const networkTracks = new Map(); // trackId -> { trackId, url, label, language, cues, maxCueDuration }
  let activeNetworkTrackId = null;

  const STYLE_CSS = `
    .${WORD_CLASS} {
      cursor: pointer !important;
      pointer-events: auto !important;
      border-radius: 5px;
      padding: 0;
      transition: background 140ms cubic-bezier(0.22, 1, 0.36, 1),
        box-shadow 140ms cubic-bezier(0.22, 1, 0.36, 1),
        color 140ms cubic-bezier(0.22, 1, 0.36, 1);
      display: inline;
    }
    .${WORD_CLASS}:hover,
    .${WORD_CLASS}.sublens-word-active {
      background: rgba(255, 255, 255, 0.16);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25),
        0 0 0 1px rgba(255, 255, 255, 0.14);
    }
    #${OVERLAY_ID},
    .${OVERLAY_CLASS} {
      position: absolute;
      left: 50%;
      bottom: 10%;
      transform: translateX(-50%);
      max-width: 88%;
      z-index: 2147483640;
      pointer-events: none;
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      padding: 6px 14px;
      background: rgba(14, 17, 24, 0.62);
      -webkit-backdrop-filter: blur(20px) saturate(170%);
      backdrop-filter: blur(20px) saturate(170%);
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22),
        0 12px 32px rgba(0, 0, 0, 0.45);
      border-radius: 10px;
    }
    .sublens-native-cue-line {
      display: inline-block;
      background: transparent;
      color: #f6f7f9;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;
      font-size: clamp(15px, 2.2vw, 24px);
      line-height: 1.45;
      padding: 1px 0;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.75);
      pointer-events: auto;
      user-select: text;
    }
  `;

  function getOpenShadowRoot(el) {
    if (!el || el.nodeType !== 1) return null;
    if (el.shadowRoot) return el.shadowRoot;
    if (
      typeof chrome !== "undefined" &&
      chrome.dom &&
      typeof chrome.dom.openOrClosedShadowRoot === "function"
    ) {
      try {
        return chrome.dom.openOrClosedShadowRoot(el) || null;
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  function isSubLensOwnHost(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.id === TOOLTIP_HOST_ID || el.id === OVERLAY_ID || el.id === STYLE_ID) {
      return true;
    }
    if (el.classList && el.classList.contains(OVERLAY_CLASS)) {
      return true;
    }
    return false;
  }

  function injectStylesIntoRoot(root) {
    if (typeof document === "undefined" || !root) return;
    if (root === document) {
      if (document.getElementById(STYLE_ID)) return;
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = STYLE_CSS;
      const target = document.head || document.documentElement;
      if (target) target.appendChild(style);
      return;
    }

    if (typeof root.querySelector === "function" && !root.querySelector(`#${STYLE_ID}`)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = STYLE_CSS;
      root.appendChild(style);
    }
  }

  function removeStylesFromAllRoots() {
    if (typeof document === "undefined") return;
    const docStyle = document.getElementById(STYLE_ID);
    if (docStyle && docStyle.parentNode) {
      docStyle.parentNode.removeChild(docStyle);
    }
    for (const root of activeObservers.keys()) {
      if (root !== document && typeof root.querySelector === "function") {
        const s = root.querySelector(`#${STYLE_ID}`);
        if (s && s.parentNode) s.parentNode.removeChild(s);
      }
    }
  }

  function deepQuerySelectorAll(root, selector) {
    const results = [];
    if (!root || typeof root.querySelectorAll !== "function") return results;

    function visit(currentRoot) {
      try {
        const matched = currentRoot.querySelectorAll(selector);
        for (const el of matched) {
          if (!isSubLensOwnHost(el)) results.push(el);
        }
      } catch (_) {
        // Ignore invalid selector on detached root
      }

      if (typeof document.createTreeWalker !== "function") return;
      const walker = document.createTreeWalker(
        currentRoot === document ? document.documentElement || document : currentRoot,
        NodeFilter.SHOW_ELEMENT
      );
      let node = walker.currentNode;
      while (node) {
        if (!isSubLensOwnHost(node)) {
          const sr = getOpenShadowRoot(node);
          if (sr) visit(sr);
        }
        node = walker.nextNode();
      }
    }

    visit(root);
    return results;
  }

  function deepFullscreenElement() {
    if (typeof document === "undefined") return null;
    let fs = document.fullscreenElement || document.webkitFullscreenElement || null;
    while (fs) {
      const sr = getOpenShadowRoot(fs);
      const inner = sr && (sr.fullscreenElement || sr.webkitFullscreenElement);
      if (!inner || inner === fs) break;
      fs = inner;
    }
    return fs;
  }

  function composedContains(container, node) {
    let cur = node;
    while (cur) {
      if (cur === container) return true;
      cur = cur.parentNode || cur.host || null;
    }
    return false;
  }

  function isOwnSubLensNode(node) {
    if (!node) return false;
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return false;
    if (isSubLensOwnHost(el)) return true;
    if (el.classList && el.classList.contains(WORD_CLASS)) return true;
    if (el.dataset && el.dataset.sublensTokenized === "1") return true;
    if (
      typeof el.closest === "function" &&
      el.closest(`#${TOOLTIP_HOST_ID}, #${OVERLAY_ID}, .${OVERLAY_CLASS}, .${WORD_CLASS}`)
    ) {
      return true;
    }
    return false;
  }

  function isIgnoredElement(el) {
    if (!el || el.nodeType !== 1) return true;
    if (isSubLensOwnHost(el)) return true;
    if (el.classList && el.classList.contains(WORD_CLASS)) return true;
    if (el.dataset && el.dataset.sublensTokenized === "1") return true;
    if (typeof el.closest === "function" && el.closest(IGNORED_ANCESTOR_SELECTOR)) {
      return true;
    }
    return false;
  }

  function isTextNodeTokenizable(textNode) {
    if (!textNode || textNode.nodeType !== 3) return false;
    if (!textNode.nodeValue || !HAS_LETTER_REGEX.test(textNode.nodeValue)) {
      return false;
    }
    const parent = textNode.parentElement;
    if (!parent || isIgnoredElement(parent)) return false;
    if (parent.closest && parent.closest('[data-sublens-tokenized="1"]')) {
      return false;
    }
    return true;
  }

  function isMutationRecordOwn(record) {
    if (!record) return true;
    if (isOwnSubLensNode(record.target)) return true;
    if (record.type === "childList") {
      const nodes = [...(record.addedNodes || []), ...(record.removedNodes || [])];
      if (nodes.length > 0 && nodes.every((n) => isOwnSubLensNode(n))) {
        return true;
      }
    }
    return false;
  }

  function drainObserverRecords() {
    let requeued = false;
    for (const obs of activeObservers.values()) {
      const records = obs.takeRecords();
      if (!records || records.length === 0) continue;
      for (const rec of records) {
        if (isMutationRecordOwn(rec)) continue;
        requeued = true;
        if (rec.type === "characterData" && rec.target && rec.target.parentElement) {
          pendingMutationRoots.add(rec.target.parentElement);
        } else if (rec.type === "childList") {
          for (const added of rec.addedNodes) {
            if (added.nodeType === 1) pendingMutationRoots.add(added);
            else if (added.nodeType === 3 && added.parentElement) {
              pendingMutationRoots.add(added.parentElement);
            }
          }
        }
      }
    }
    if (requeued) {
      scheduleMutationFlush();
    }
  }

  function tokenizeElement(el) {
    if (!el || el.nodeType !== 1 || isIgnoredElement(el)) return false;

    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        return isTextNodeTokenizable(node)
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_REJECT;
      }
    });

    const textNodes = [];
    let current;
    while ((current = walker.nextNode()) !== null) {
      textNodes.push(current);
    }

    if (textNodes.length === 0) return false;

    let changed = false;
    for (const textNode of textNodes) {
      if (!textNode.isConnected || !textNode.parentNode || !isTextNodeTokenizable(textNode)) {
        continue;
      }
      try {
        const frag = createWordFragment(document, textNode.nodeValue);
        textNode.parentNode.replaceChild(frag, textNode);
        changed = true;
      } catch (_) {
        // Ignore transient DOM mutation race
      }
    }

    if (changed) {
      const rootNode = typeof el.getRootNode === "function" ? el.getRootNode() : null;
      if (rootNode && rootNode !== document && observedRoots.has(rootNode)) {
        injectStylesIntoRoot(rootNode);
      }
      drainObserverRecords();
    }
    return changed;
  }

  function unwrapElementWords(el) {
    if (!el || typeof el.querySelectorAll !== "function") return;
    const words = el.querySelectorAll(`.${WORD_CLASS}`);
    const parentsToNormalize = new Set();
    for (const span of words) {
      if (!span.parentNode) continue;
      const parent = span.parentNode;
      parent.replaceChild(document.createTextNode(span.textContent || ""), span);
      parentsToNormalize.add(parent);
    }
    for (const parent of parentsToNormalize) {
      if (typeof parent.normalize === "function") {
        parent.normalize();
      }
    }
    if (el.dataset) {
      delete el.dataset.sublensCueRoot;
    }
  }

  function unwrapAllWords() {
    if (typeof document === "undefined") return;
    const words = deepQuerySelectorAll(document, `.${WORD_CLASS}`);
    const parentsToNormalize = new Set();

    for (const span of words) {
      if (!span.parentNode) continue;
      const parent = span.parentNode;
      parent.replaceChild(document.createTextNode(span.textContent || ""), span);
      parentsToNormalize.add(parent);
    }

    for (const parent of parentsToNormalize) {
      if (typeof parent.normalize === "function") {
        parent.normalize();
      }
    }

    for (const cueRoot of deepQuerySelectorAll(document, '[data-sublens-cue-root="1"]')) {
      if (cueRoot.dataset) delete cueRoot.dataset.sublensCueRoot;
    }

    drainObserverRecords();
  }

  // --- Visible Video Discovery & Spatial Subtitle Heuristic ---

  function invalidateVideoCache() {
    visibleVideosCache = null;
    visibleVideosCacheAt = 0;
  }

  function getVisibleVideos() {
    if (typeof document === "undefined") return [];
    const now = Date.now();
    if (visibleVideosCache && now - visibleVideosCacheAt < 100) {
      return visibleVideosCache;
    }

    const vw = global.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = global.innerHeight || document.documentElement.clientHeight || 768;
    const allVideos = deepQuerySelectorAll(document, "video");
    const visible = [];

    for (const video of allVideos) {
      if (!video.isConnected) continue;
      const r = video.getBoundingClientRect();
      if (r.width < 160 || r.height < 90) continue;
      if (r.bottom <= 0 || r.right <= 0 || r.top >= vh || r.left >= vw) continue;

      if (typeof global.getComputedStyle === "function") {
        const cs = global.getComputedStyle(video);
        if (
          cs.display === "none" ||
          cs.visibility === "hidden" ||
          parseFloat(cs.opacity) <= 0.05
        ) {
          continue;
        }
      }
      visible.push({ video, rect: r });
    }

    visibleVideosCache = visible;
    visibleVideosCacheAt = now;
    return visible;
  }

  function getAttrsText(el) {
    if (!el || el.nodeType !== 1) return "";
    const cls = typeof el.className === "string" ? el.className : "";
    const id = el.id || "";
    const aria = el.getAttribute ? el.getAttribute("aria-label") || "" : "";
    return `${cls} ${id} ${aria}`.trim();
  }

  function checkElementHardFilters(el, vRect, matchedSelector) {
    if (!el || el.nodeType !== 1 || isIgnoredElement(el)) return false;
    if (staticBlacklist.has(el)) return false;

    // Avoid interactive focusable widgets unless explicitly matched as a known subtitle selector
    if (!matchedSelector && el.hasAttribute && el.hasAttribute("tabindex")) {
      const ti = el.getAttribute("tabindex");
      if (ti !== null && ti !== "-1") return false;
    }

    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    if (isLikelyControlOrTimestamp(text, getAttrsText(el))) {
      return false;
    }

    // Check ancestor negative keywords when matching broad [class*="subtitle" i] or spatial candidates
    let cur = el.parentElement;
    let depth = 0;
    while (cur && depth < 4) {
      const attrs = getAttrsText(cur);
      if (
        attrs &&
        !/(?:subtitle|caption|timedtext)/i.test(attrs) &&
        NEGATIVE_KEYWORD_REGEX.test(attrs)
      ) {
        return false;
      }
      cur = cur.parentElement;
      depth++;
    }

    if (typeof el.getBoundingClientRect !== "function") return true;
    const elRect = el.getBoundingClientRect();
    if (elRect.width < 12 || elRect.height < 10) return false;

    if (typeof global.getComputedStyle === "function") {
      const cs = global.getComputedStyle(el);
      if (
        cs.display === "none" ||
        cs.visibility === "hidden" ||
        parseFloat(cs.opacity) < 0.15
      ) {
        return false;
      }
      if (
        cs.clip === "rect(0px, 0px, 0px, 0px)" ||
        (cs.clipPath && cs.clipPath.includes("inset(50%)"))
      ) {
        return false;
      }

      const fontSize = parseFloat(cs.fontSize) || 14;
      const maxAllowedFont = vRect ? Math.max(64, vRect.height * 0.12) : 72;
      if (fontSize < 11 || fontSize > maxAllowedFont) return false;

      const lineHeight = parseFloat(cs.lineHeight) || fontSize * 1.25;
      if (lineHeight > 0 && Math.round(elRect.height / lineHeight) > 4) {
        return false;
      }

      if (vRect) {
        const cy = elRect.top + elRect.height / 2;
        const dx = Math.abs(
          elRect.left + elRect.width / 2 - (vRect.left + vRect.width / 2)
        );
        const inTop20 = cy <= vRect.top + 0.2 * vRect.height;
        if (
          !matchedSelector &&
          ((inTop20 && dx > 0.28 * vRect.width) ||
            (parseFloat(cs.opacity) < 0.65 && cs.pointerEvents === "none"))
        ) {
          return false;
        }
      }
    }

    return true;
  }

  function findOverlappingVideoEntry(elRect, visibleVideos) {
    let best = null;
    let bestArea = 0;
    for (const entry of visibleVideos) {
      const vr = entry.rect;
      const ox = Math.max(0, Math.min(elRect.right, vr.right) - Math.max(elRect.left, vr.left));
      const oy = Math.max(0, Math.min(elRect.bottom, vr.bottom) - Math.max(elRect.top, vr.top));
      const area = ox * oy;
      if (area > bestArea) {
        bestArea = area;
        best = entry;
      }
    }
    return best;
  }

  function evaluateAndTokenizeSpatial(el, visibleVideos) {
    if (!el || el.nodeType !== 1 || !el.isConnected || isIgnoredElement(el)) return;
    if (visibleVideos.length === 0) return;

    const elRect = el.getBoundingClientRect();
    const videoEntry = findOverlappingVideoEntry(elRect, visibleVideos);
    if (!videoEntry) return;

    const matchedSelector =
      typeof el.matches === "function" && el.matches(SUBTITLE_SELECTOR);
    if (!checkElementHardFilters(el, videoEntry.rect, matchedSelector)) return;

    const cs =
      typeof global.getComputedStyle === "function"
        ? global.getComputedStyle(el)
        : null;
    const parentCs =
      cs && el.parentElement && typeof global.getComputedStyle === "function"
        ? global.getComputedStyle(el.parentElement)
        : null;

    const fontSize = cs ? parseFloat(cs.fontSize) || 14 : 16;
    const bgAlpha = Math.max(
      cs ? parseAlpha(cs.backgroundColor) : 0,
      parentCs ? parseAlpha(parentCs.backgroundColor) : 0
    );
    const flexCentered = Boolean(
      parentCs &&
        parentCs.display &&
        parentCs.display.includes("flex") &&
        (parentCs.justifyContent === "center" || parentCs.alignItems === "center")
    );
    const lastMut = mutatedAtMap.get(el) || 0;
    const isDynamic = Date.now() - lastMut <= 2000;
    const ariaLive = Boolean(
      (el.getAttribute && el.getAttribute("aria-live")) ||
        (el.getAttribute && el.getAttribute("role") === "status")
    );

    const score = scoreSpatialCandidate({
      elRect,
      vRect: videoEntry.rect,
      textAlign: cs ? cs.textAlign : "",
      flexCentered,
      textShadow: cs ? cs.textShadow : "none",
      webkitTextStrokeWidth: cs ? cs.webkitTextStrokeWidth : "0px",
      bgAlpha,
      fontSize,
      isDynamic,
      ariaLive,
      matchedSelector
    });

    if (!matchedSelector && score < 4) return;

    // Static top-zone title / watermark guard while playing
    const cy = elRect.top + elRect.height / 2;
    const inTop20 = cy <= videoEntry.rect.top + 0.2 * videoEntry.rect.height;
    if (!matchedSelector && inTop20 && !videoEntry.video.paused) {
      const normalizedText = (el.textContent || "").replace(/\s+/g, " ").trim();
      const prev = staticTextTracker.get(el);
      const now = Date.now();
      if (!prev || prev.text !== normalizedText) {
        staticTextTracker.set(el, { text: normalizedText, firstSeen: now });
      } else if (now - prev.firstSeen > STATIC_TITLE_MAX_MS) {
        staticBlacklist.add(el);
        unwrapElementWords(el);
        return;
      }
    }

    el.dataset.sublensCueRoot = "1";
    tokenizeElement(el);
  }

  function collectSpatialCandidates(root, visibleVideos) {
    if (!root || root.nodeType !== 1 || isIgnoredElement(root)) return;
    if (visibleVideos.length === 0) return;

    // Walk down to leaf/tight text-bearing containers
    const candidates = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        if (isIgnoredElement(node)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    let node = walker.currentNode;
    while (node) {
      let hasDirectLetterText = false;
      for (const child of node.childNodes) {
        if (child.nodeType === 3 && HAS_LETTER_REGEX.test(child.nodeValue || "")) {
          hasDirectLetterText = true;
          break;
        }
      }

      if (hasDirectLetterText) {
        // Group tight cue-line wrappers if parent is compact and overlaps a video
        const parent = node.parentElement;
        if (
          parent &&
          !isIgnoredElement(parent) &&
          parent !== document.body &&
          parent !== document.documentElement
        ) {
          const pRect = parent.getBoundingClientRect();
          const vEntry = findOverlappingVideoEntry(pRect, visibleVideos);
          if (
            vEntry &&
            pRect.height > 0 &&
            pRect.height <= 0.4 * vEntry.rect.height &&
            pRect.width <= 0.98 * vEntry.rect.width &&
            !isLikelyControlOrTimestamp(parent.textContent || "", getAttrsText(parent))
          ) {
            candidates.push(parent);
          } else {
            candidates.push(node);
          }
        } else {
          candidates.push(node);
        }
      }
      node = walker.nextNode();
    }

    const unique = new Set(candidates);
    for (const cand of unique) {
      evaluateAndTokenizeSpatial(cand, visibleVideos);
    }
  }

  function scanRootForSubtitles(root) {
    if (!root) return;
    if (root.nodeType === 1 && isIgnoredElement(root)) return;

    const visibleVideos = getVisibleVideos();

    if (root.nodeType === 1 && typeof root.matches === "function" && root.matches(SUBTITLE_SELECTOR)) {
      if (checkElementHardFilters(root, null, true)) {
        root.dataset.sublensCueRoot = "1";
        tokenizeElement(root);
      }
    }

    if (typeof root.querySelectorAll === "function") {
      try {
        const matches = root.querySelectorAll(SUBTITLE_SELECTOR);
        for (const el of matches) {
          if (checkElementHardFilters(el, null, true)) {
            el.dataset.sublensCueRoot = "1";
            tokenizeElement(el);
          }
        }
      } catch (_) {
        // Ignore invalid selector on detached root
      }
    }

    if (visibleVideos.length > 0) {
      const scanStart =
        root.nodeType === 1
          ? root
          : root === document
          ? document.body || document.documentElement
          : null;
      if (scanStart) {
        collectSpatialCandidates(scanStart, visibleVideos);
      }
    }
  }

  // --- Mode B & Network Fallback: Native <video> + PageBridge Cue Overlay ---

  function resolveOverlayContainer(video) {
    const fsEl = deepFullscreenElement();
    if (
      fsEl &&
      fsEl !== video &&
      fsEl.nodeName !== "VIDEO" &&
      fsEl.nodeName !== "IFRAME" &&
      composedContains(fsEl, video)
    ) {
      return fsEl;
    }

    if (video.parentElement) {
      return video.parentElement;
    }

    const rootNode =
      typeof video.getRootNode === "function" ? video.getRootNode() : null;
    if (typeof ShadowRoot !== "undefined" && rootNode instanceof ShadowRoot) {
      return rootNode;
    }

    return document.body || document.documentElement;
  }

  function restoreContainerPosition(entry) {
    if (!entry || !entry.containerEl) return;
    if (entry.modifiedPosition) {
      entry.containerEl.style.position = entry.prevPosition || "";
      entry.modifiedPosition = false;
      entry.prevPosition = "";
    }
  }

  function ensureOverlayForVideo(video) {
    const entry = trackedVideos.get(video);
    if (!entry) return null;

    const targetContainer = resolveOverlayContainer(video);
    if (!targetContainer) return null;

    if (entry.containerEl !== targetContainer) {
      restoreContainerPosition(entry);
      entry.containerEl = targetContainer;
    }

    if (
      typeof Element !== "undefined" &&
      targetContainer instanceof Element &&
      targetContainer !== document.body &&
      targetContainer !== document.documentElement &&
      typeof global.getComputedStyle === "function"
    ) {
      const computedPos = global.getComputedStyle(targetContainer).position;
      if (computedPos === "static") {
        entry.prevPosition = targetContainer.style.position;
        targetContainer.style.position = "relative";
        entry.modifiedPosition = true;
      }
    }

    if (typeof ShadowRoot !== "undefined" && targetContainer instanceof ShadowRoot) {
      injectStylesIntoRoot(targetContainer);
    }

    if (!entry.overlayEl) {
      const overlay = document.createElement("div");
      overlay.className = OVERLAY_CLASS;
      if (!document.getElementById(OVERLAY_ID)) {
        overlay.id = OVERLAY_ID;
      }
      overlay.style.display = "none";
      entry.overlayEl = overlay;
    }

    if (entry.overlayEl.parentNode !== targetContainer) {
      targetContainer.appendChild(entry.overlayEl);
      drainObserverRecords();
    }

    return entry.overlayEl;
  }

  function removeOverlayForVideo(video) {
    const entry = trackedVideos.get(video);
    if (!entry) return;
    if (entry.overlayEl && entry.overlayEl.parentNode) {
      entry.overlayEl.parentNode.removeChild(entry.overlayEl);
      drainObserverRecords();
    }
    entry.overlayEl = null;
    entry.lastNetworkCueKey = null;
    restoreContainerPosition(entry);
  }

  function hasActiveDomSubtitlesForVideo(video) {
    const vRect = video.getBoundingClientRect();
    if (vRect.width <= 0 || vRect.height <= 0) return false;

    const candidates = deepQuerySelectorAll(
      document,
      `${SUBTITLE_SELECTOR}, [data-sublens-cue-root="1"]`
    );

    for (const el of candidates) {
      if (!el.isConnected || isIgnoredElement(el)) continue;
      if (!HAS_LETTER_REGEX.test(el.textContent || "")) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (typeof global.getComputedStyle === "function") {
        const cs = global.getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.1) {
          continue;
        }
      }
      const ox = Math.max(0, Math.min(r.right, vRect.right) - Math.max(r.left, vRect.left));
      const oy = Math.max(0, Math.min(r.bottom, vRect.bottom) - Math.max(r.top, vRect.top));
      if (ox > 0 && oy > 0) return true;
    }
    return false;
  }

  function findActiveCuesAtTime(cues, t, maxCueDuration) {
    if (!Array.isArray(cues) || cues.length === 0 || !Number.isFinite(t)) {
      return [];
    }

    // Upper-bound binary search: first index with cue.start > t
    let lo = 0;
    let hi = cues.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cues[mid].start <= t) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    const active = [];
    const maxSpan = Number.isFinite(maxCueDuration) && maxCueDuration > 0 ? maxCueDuration : 300;
    for (let i = lo - 1; i >= 0; i--) {
      const c = cues[i];
      if (t - c.start > maxSpan) break;
      if (c.start <= t && t <= c.end) {
        active.push(c);
      }
    }

    active.reverse();
    return active;
  }

  function isPrimaryVideoForNetworkTrack(video, track) {
    const visible = getVisibleVideos();
    if (visible.length === 0) return false;
    if (visible.length === 1) return visible[0].video === video;

    const trackLastEnd =
      track && track.cues && track.cues.length > 0
        ? track.cues[track.cues.length - 1].end
        : 0;

    // Filter out likely pre-roll ads if longer visible videos exist
    const nonAd = visible.filter(({ video: v }) => {
      if (
        Number.isFinite(v.duration) &&
        v.duration > 0 &&
        trackLastEnd > 0 &&
        v.duration < trackLastEnd * 0.5
      ) {
        return false;
      }
      return true;
    });

    const pool = nonAd.length > 0 ? nonAd : visible;
    let best = pool[0];
    let bestScore = -1;

    for (const item of pool) {
      const area = item.rect.width * item.rect.height;
      const playingBonus = !item.video.paused && !item.video.ended ? 1e9 : 0;
      const score = playingBonus + area;
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }

    return best.video === video;
  }

  function renderLinesIntoOverlay(video, lines, cueKey) {
    const entry = trackedVideos.get(video);
    if (!entry) return;

    if (cueKey !== null && entry.lastNetworkCueKey === cueKey) {
      return;
    }

    if (!lines || lines.length === 0) {
      entry.lastNetworkCueKey = cueKey;
      if (entry.overlayEl) {
        entry.overlayEl.textContent = "";
        entry.overlayEl.style.display = "none";
        drainObserverRecords();
      }
      return;
    }

    const overlay = ensureOverlayForVideo(video);
    if (!overlay) return;

    entry.lastNetworkCueKey = cueKey;
    const fullContext = lines.join(" ");
    overlay.textContent = "";

    for (const line of lines) {
      const lineEl = document.createElement("div");
      lineEl.className = "sublens-native-cue-line";
      lineEl.setAttribute("dir", "auto");
      lineEl.dataset.sublensContext = fullContext;
      lineEl.appendChild(createWordFragment(document, line));
      overlay.appendChild(lineEl);
    }

    overlay.style.display = "flex";
    drainObserverRecords();
  }

  function renderVideoOverlay(video) {
    if (!isRunning || !options.overlayMode || !video.isConnected) {
      removeOverlayForVideo(video);
      return false;
    }

    const tracks = video.textTracks;
    let hasNativeTracks = false;
    const nativeLines = [];

    if (tracks && tracks.length > 0) {
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        if (!hiddenTracks.has(track) && track.mode !== "showing") {
          continue;
        }
        hasNativeTracks = true;
        if (track.mode === "showing") {
          hiddenTracks.add(track);
          track.mode = "hidden";
        }

        const cues = track.activeCues;
        if (!cues || cues.length === 0) continue;

        for (let j = 0; j < cues.length; j++) {
          const cleaned = cleanCueText(cues[j].text);
          if (!cleaned) continue;
          const lines = cleaned.split(/\r?\n/);
          for (const line of lines) {
            const trimmed = line.trim();
            if (trimmed) nativeLines.push(trimmed);
          }
        }
      }
    }

    // 1. Native TextTrack takes precedence when present
    if (hasNativeTracks) {
      renderLinesIntoOverlay(video, nativeLines, null);
      return false;
    }

    // 2. DOM subtitles overlapping this video take precedence
    if (hasActiveDomSubtitlesForVideo(video)) {
      removeOverlayForVideo(video);
      return false;
    }

    // 3. Fallback to network/TextTrack bridge cues on primary video
    const netTrack = activeNetworkTrackId ? networkTracks.get(activeNetworkTrackId) : null;
    if (!netTrack || !Array.isArray(netTrack.cues) || netTrack.cues.length === 0) {
      removeOverlayForVideo(video);
      return false;
    }

    if (!isPrimaryVideoForNetworkTrack(video, netTrack)) {
      removeOverlayForVideo(video);
      return false;
    }

    const activeCues = findActiveCuesAtTime(
      netTrack.cues,
      video.currentTime,
      netTrack.maxCueDuration
    );

    const netLines = [];
    for (const cue of activeCues) {
      const parts = cue.text.split(/\r?\n/);
      for (const p of parts) {
        const trimmed = p.trim();
        if (trimmed) netLines.push(trimmed);
      }
    }

    const cueKey = netLines.join("\n");
    renderLinesIntoOverlay(video, netLines, cueKey);
    return !video.paused && !video.ended;
  }

  function stopNetworkSyncLoop() {
    if (networkRafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(networkRafId);
    }
    networkRafId = null;
  }

  function startNetworkSyncLoop() {
    if (networkRafId !== null || typeof requestAnimationFrame !== "function") return;
    function tick() {
      networkRafId = null;
      if (!isRunning || !options.overlayMode) return;
      let keepRunning = false;
      for (const video of trackedVideos.keys()) {
        if (video.isConnected && renderVideoOverlay(video)) {
          keepRunning = true;
        }
      }
      if (keepRunning) {
        networkRafId = requestAnimationFrame(tick);
      }
    }
    networkRafId = requestAnimationFrame(tick);
  }

  function renderAllVideoOverlays() {
    if (!isRunning) return;
    let needsRaf = false;
    for (const video of trackedVideos.keys()) {
      if (video.isConnected && renderVideoOverlay(video)) {
        needsRaf = true;
      }
    }
    if (needsRaf) {
      startNetworkSyncLoop();
    } else {
      stopNetworkSyncLoop();
    }
  }

  function attachTrackCueListener(video, track) {
    if (!track || listenedTracks.has(track)) return;
    listenedTracks.add(track);
    track.addEventListener("cuechange", () => {
      if (isRunning) {
        renderVideoOverlay(video);
      }
    });
  }

  function syncVideoTracks(video) {
    const tracks = video.textTracks;
    if (tracks) {
      for (let i = 0; i < tracks.length; i++) {
        const track = tracks[i];
        attachTrackCueListener(video, track);

        if (options.overlayMode) {
          if (track.mode === "showing") {
            hiddenTracks.add(track);
            track.mode = "hidden";
          }
        } else if (hiddenTracks.has(track)) {
          if (track.mode === "hidden") {
            track.mode = "showing";
          }
          hiddenTracks.delete(track);
        }
      }
    }

    if (renderVideoOverlay(video)) {
      startNetworkSyncLoop();
    }
  }

  function attachVideo(video) {
    if (!video || video.nodeName !== "VIDEO" || trackedVideos.has(video)) return;
    invalidateVideoCache();

    const onAddTrack = (e) => {
      if (e && e.track) {
        attachTrackCueListener(video, e.track);
      }
      if (isRunning) syncVideoTracks(video);
    };

    const onTrackListChange = () => {
      if (isRunning) syncVideoTracks(video);
    };

    const onVideoTimeUpdate = () => {
      if (isRunning && options.overlayMode) {
        renderVideoOverlay(video);
      }
    };

    const onVideoPlaying = () => {
      invalidateVideoCache();
      if (isRunning && options.overlayMode && renderVideoOverlay(video)) {
        startNetworkSyncLoop();
      }
    };

    const onVideoPauseOrEnd = () => {
      if (isRunning) {
        renderAllVideoOverlays();
      }
    };

    if (video.textTracks) {
      video.textTracks.addEventListener("addtrack", onAddTrack);
      video.textTracks.addEventListener("change", onTrackListChange);
    }

    video.addEventListener("timeupdate", onVideoTimeUpdate);
    video.addEventListener("seeked", onVideoTimeUpdate);
    video.addEventListener("playing", onVideoPlaying);
    video.addEventListener("pause", onVideoPauseOrEnd);
    video.addEventListener("ended", onVideoPauseOrEnd);

    trackedVideos.set(video, {
      overlayEl: null,
      containerEl: null,
      prevPosition: "",
      modifiedPosition: false,
      lastNetworkCueKey: null,
      cleanupTrackListeners: () => {
        if (video.textTracks) {
          video.textTracks.removeEventListener("addtrack", onAddTrack);
          video.textTracks.removeEventListener("change", onTrackListChange);
        }
        video.removeEventListener("timeupdate", onVideoTimeUpdate);
        video.removeEventListener("seeked", onVideoTimeUpdate);
        video.removeEventListener("playing", onVideoPlaying);
        video.removeEventListener("pause", onVideoPauseOrEnd);
        video.removeEventListener("ended", onVideoPauseOrEnd);
      }
    });

    syncVideoTracks(video);
  }

  function scanVideos(root) {
    if (!root) return;
    if (root.nodeType === 1 && root.nodeName === "VIDEO") {
      attachVideo(root);
    }
    const videos = deepQuerySelectorAll(root, "video");
    for (const video of videos) {
      attachVideo(video);
    }
  }

  function cleanupDetachedResources() {
    let videoRemoved = false;
    for (const [video, entry] of trackedVideos.entries()) {
      if (!video.isConnected) {
        entry.cleanupTrackListeners();
        removeOverlayForVideo(video);
        trackedVideos.delete(video);
        videoRemoved = true;
      }
    }
    if (videoRemoved) invalidateVideoCache();

    for (const [root, obs] of activeObservers.entries()) {
      if (root !== document && root.host && !root.host.isConnected) {
        obs.disconnect();
        activeObservers.delete(root);
      }
    }
  }

  function restoreAllHiddenTracks() {
    for (const track of hiddenTracks) {
      try {
        if (track.mode === "hidden") {
          track.mode = "showing";
        }
      } catch (_) {
        // Ignore detached or cross-origin track errors
      }
    }
    hiddenTracks.clear();
  }

  // --- Page Bridge Message Handling ---

  function normalizeSegmentKey(url) {
    if (!url || typeof url !== "string") return "";
    const noQuery = url.replace(/[?#].*$/, "");
    if (/(?:[_-]?\d+)+\.(?:vtt|srt)$/i.test(noQuery)) {
      return noQuery.replace(/(?:[_-]?\d+)+\.(vtt|srt)$/i, ".$1");
    }
    return "";
  }

  function computeMaxDuration(cues) {
    let maxDur = 0;
    for (const c of cues) {
      const dur = c.end - c.start;
      if (dur > maxDur) maxDur = dur;
    }
    return maxDur;
  }

  function mergeAndSortCues(existingCues, incomingCues) {
    const map = new Map();
    for (const c of existingCues) {
      const key = `${Math.round(c.start * 1000)}|${Math.round(c.end * 1000)}|${c.text}`;
      map.set(key, c);
    }
    for (const c of incomingCues) {
      const key = `${Math.round(c.start * 1000)}|${Math.round(c.end * 1000)}|${c.text}`;
      map.set(key, c);
    }
    const merged = Array.from(map.values());
    merged.sort((a, b) => a.start - b.start || a.end - b.end);
    return merged;
  }

  function upsertNetworkTrack(payload) {
    if (!payload || !Array.isArray(payload.cues) || payload.cues.length === 0) return;
    const incomingId = payload.trackId || "net_default";
    const segKey = normalizeSegmentKey(payload.url);

    let targetEntry = networkTracks.get(incomingId) || null;
    if (!targetEntry && segKey) {
      for (const entry of networkTracks.values()) {
        if (
          entry.segmentKey === segKey &&
          entry.language === (payload.language || "")
        ) {
          targetEntry = entry;
          break;
        }
      }
    }

    if (targetEntry) {
      targetEntry.cues = mergeAndSortCues(targetEntry.cues, payload.cues);
      targetEntry.maxCueDuration = computeMaxDuration(targetEntry.cues);
      activeNetworkTrackId = targetEntry.trackId;
    } else {
      const sorted = mergeAndSortCues([], payload.cues);
      const entry = {
        trackId: incomingId,
        url: payload.url || "",
        segmentKey: segKey,
        label: payload.label || "",
        language: payload.language || "",
        cues: sorted,
        maxCueDuration: computeMaxDuration(sorted)
      };
      networkTracks.set(incomingId, entry);
      while (networkTracks.size > MAX_NETWORK_TRACKS) {
        const oldest = networkTracks.keys().next().value;
        networkTracks.delete(oldest);
      }
      activeNetworkTrackId = incomingId;
    }

    renderAllVideoOverlays();
  }

  function handleBridgeMessage(event) {
    if (!isRunning || typeof window === "undefined") return;
    if (
      event.source !== window ||
      !event.data ||
      event.data.source !== BRIDGE_SOURCE
    ) {
      return;
    }

    const { type, payload } = event.data;
    if (type === "SHADOW_ATTACHED") {
      if (payload && payload.mode === "open" && document.documentElement) {
        queueMicrotask(() => {
          if (isRunning && document.documentElement) {
            walkRoots(document.documentElement);
          }
        });
      }
    } else if (type === "SUBTITLE_TRACK" || type === "TEXT_TRACK_CUES") {
      upsertNetworkTrack(payload);
    }
  }

  function requestBridgeSync() {
    if (typeof window === "undefined") return;
    try {
      window.postMessage(
        {
          source: ISOLATED_SOURCE,
          version: 1,
          type: "BRIDGE_SYNC_REQUEST"
        },
        "*"
      );
    } catch (_) {
      // Ignore postMessage errors
    }
  }

  // --- Shadow DOM Traversal & MutationObserver ---

  function flushPendingMutations() {
    mutationRafId = null;
    if (!isRunning) {
      pendingMutationRoots.clear();
      return;
    }

    const roots = Array.from(pendingMutationRoots);
    pendingMutationRoots.clear();
    if (roots.length === 0) return;

    const visibleVideos = getVisibleVideos();
    for (const root of roots) {
      if (!root || !root.isConnected || isIgnoredElement(root)) continue;
      if (typeof root.matches === "function" && root.matches(SUBTITLE_SELECTOR)) {
        if (checkElementHardFilters(root, null, true)) {
          root.dataset.sublensCueRoot = "1";
          tokenizeElement(root);
        }
      }
      if (typeof root.querySelectorAll === "function") {
        try {
          const matched = root.querySelectorAll(SUBTITLE_SELECTOR);
          for (const el of matched) {
            if (checkElementHardFilters(el, null, true)) {
              el.dataset.sublensCueRoot = "1";
              tokenizeElement(el);
            }
          }
        } catch (_) {
          // Ignore query error
        }
      }
      if (visibleVideos.length > 0) {
        collectSpatialCandidates(root, visibleVideos);
      }
    }
  }

  function scheduleMutationFlush() {
    if (mutationRafId !== null) return;
    if (typeof requestAnimationFrame === "function") {
      mutationRafId = requestAnimationFrame(flushPendingMutations);
    } else {
      mutationRafId = setTimeout(flushPendingMutations, 16);
    }
  }

  function handleMutations(mutations) {
    if (!isRunning) return;
    const now = Date.now();
    let hasAddedOrText = false;
    let hasRemoved = false;

    for (const mutation of mutations) {
      if (isMutationRecordOwn(mutation)) continue;

      if (mutation.type === "characterData") {
        const textNode = mutation.target;
        const parent = textNode && textNode.parentElement;
        if (!parent) continue;
        if (parent.classList && parent.classList.contains(WORD_CLASS)) {
          // Recycled span mutated in-place: re-tokenize cue root
          const cueRoot =
            (parent.closest &&
              parent.closest(`[data-sublens-cue-root="1"], ${SUBTITLE_SELECTOR}`)) ||
            parent.parentElement;
          if (cueRoot) {
            unwrapElementWords(cueRoot);
            mutatedAtMap.set(cueRoot, now);
            pendingMutationRoots.add(cueRoot);
            hasAddedOrText = true;
          }
          continue;
        }
        if (!isIgnoredElement(parent)) {
          mutatedAtMap.set(parent, now);
          pendingMutationRoots.add(parent);
          hasAddedOrText = true;
        }
        continue;
      }

      if (mutation.type === "childList") {
        for (const added of mutation.addedNodes) {
          if (isOwnSubLensNode(added)) continue;
          if (added.nodeType === 1) {
            if (isIgnoredElement(added)) continue;
            walkRoots(added);
            scanVideos(added);
            mutatedAtMap.set(added, now);
            pendingMutationRoots.add(added);
            hasAddedOrText = true;
          } else if (added.nodeType === 3) {
            const parent = added.parentElement;
            if (!parent || isIgnoredElement(parent)) continue;
            if (parent.classList && parent.classList.contains(WORD_CLASS)) {
              const cueRoot =
                (parent.closest &&
                  parent.closest(`[data-sublens-cue-root="1"], ${SUBTITLE_SELECTOR}`)) ||
                parent.parentElement;
              if (cueRoot) {
                unwrapElementWords(cueRoot);
                mutatedAtMap.set(cueRoot, now);
                pendingMutationRoots.add(cueRoot);
                hasAddedOrText = true;
              }
            } else {
              mutatedAtMap.set(parent, now);
              pendingMutationRoots.add(parent);
              hasAddedOrText = true;
            }
          }
        }

        if (mutation.removedNodes && mutation.removedNodes.length > 0) {
          hasRemoved = true;
        }
      }
    }

    if (hasRemoved) {
      cleanupDetachedResources();
    }
    if (hasAddedOrText) {
      scheduleMutationFlush();
    }
  }

  function observeRoot(root) {
    if (!root || observedRoots.has(root) || typeof MutationObserver === "undefined") {
      return;
    }
    observedRoots.add(root);
    injectStylesIntoRoot(root);

    const target = root === document ? document.documentElement || document : root;
    if (!target) return;

    const obs = new MutationObserver(handleMutations);
    obs.observe(target, {
      childList: true,
      subtree: true,
      characterData: true
    });
    activeObservers.set(root, obs);
  }

  function walkRoots(startNode) {
    if (!startNode) return;
    if (startNode.nodeType === 1 && isSubLensOwnHost(startNode)) return;

    if (startNode.nodeType === 1) {
      const sr = getOpenShadowRoot(startNode);
      if (sr && !observedRoots.has(sr)) {
        observeRoot(sr);
        scanVideos(sr);
        scanRootForSubtitles(sr);
        walkRoots(sr);
      }
    }

    if (typeof document.createTreeWalker !== "function") return;
    const walkerStart =
      startNode === document
        ? document.documentElement || document
        : startNode;
    if (!walkerStart) return;

    const walker = document.createTreeWalker(walkerStart, NodeFilter.SHOW_ELEMENT);
    let node = walker.nextNode();
    while (node) {
      if (!isSubLensOwnHost(node)) {
        const sr = getOpenShadowRoot(node);
        if (sr && !observedRoots.has(sr)) {
          observeRoot(sr);
          scanVideos(sr);
          scanRootForSubtitles(sr);
          walkRoots(sr);
        }
      }
      node = walker.nextNode();
    }
  }

  function stopAllObservers() {
    for (const obs of activeObservers.values()) {
      obs.disconnect();
    }
    activeObservers.clear();
    observedRoots = new WeakSet();
    pendingMutationRoots.clear();
    if (mutationRafId !== null) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(mutationRafId);
      clearTimeout(mutationRafId);
      mutationRafId = null;
    }
  }

  // --- Transparent Click-Catcher Hit-Testing & Event Pipeline ---

  function isOpaqueBlocker(el) {
    if (!el || el.nodeType !== 1) return false;
    if (
      typeof el.matches === "function" &&
      el.matches('button, a, [role="menu"], [role="menuitem"], [role="dialog"]')
    ) {
      if (!el.querySelector(`.${WORD_CLASS}`)) {
        return true;
      }
    }

    if (typeof global.getComputedStyle === "function") {
      const cs = global.getComputedStyle(el);
      const alpha = parseAlpha(cs.backgroundColor);
      if (
        alpha >= 0.5 &&
        !el.querySelector(`.${WORD_CLASS}`) &&
        !(el.closest && el.closest('[data-sublens-cue-root="1"]'))
      ) {
        return true;
      }
    }
    return false;
  }

  function findWordAtPoint(x, y) {
    if (
      typeof document === "undefined" ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return null;
    }

    const stack = [];
    const seen = new Set();

    (function walk(root) {
      if (!root || typeof root.elementsFromPoint !== "function") return;
      let els;
      try {
        els = root.elementsFromPoint(x, y);
      } catch (_) {
        return;
      }
      if (!els || typeof els[Symbol.iterator] !== "function") return;

      for (const el of els) {
        if (!el || seen.has(el)) continue;
        seen.add(el);
        stack.push(el);
        const sr = getOpenShadowRoot(el);
        if (sr) walk(sr);
      }
    })(document);

    for (const el of stack) {
      if (
        el.id === TOOLTIP_HOST_ID ||
        (el.classList && el.classList.contains("sl-card"))
      ) {
        return null;
      }
      const wordEl =
        el.classList && el.classList.contains(WORD_CLASS)
          ? el
          : typeof el.closest === "function"
          ? el.closest(`.${WORD_CLASS}`)
          : null;
      if (wordEl) return wordEl;
      if (isOpaqueBlocker(el)) return null;
    }

    return null;
  }

  function isWordAtPoint(x, y) {
    return Boolean(findWordAtPoint(x, y));
  }

  function extractContext(wordEl) {
    if (!wordEl) return "";
    const cueLine = wordEl.closest && wordEl.closest(".sublens-native-cue-line");
    if (cueLine && cueLine.dataset && cueLine.dataset.sublensContext) {
      return cueLine.dataset.sublensContext;
    }

    const cueRoot =
      wordEl.closest && wordEl.closest('[data-sublens-cue-root="1"]');
    if (cueRoot) {
      return (cueRoot.textContent || "").replace(/\s+/g, " ").trim().slice(0, 400);
    }

    const container =
      (wordEl.closest &&
        wordEl.closest(
          `.captions-text, .caption-window, .player-timedtext-text-container, .vjs-text-track-cue, ${SUBTITLE_SELECTOR}`
        )) ||
      wordEl.parentElement;

    const raw = container ? container.textContent : wordEl.textContent;
    return (raw || "").replace(/\s+/g, " ").trim().slice(0, 400);
  }

  function triggerWordInteract(wordEl, fallbackSnapshot) {
    if (!isRunning || typeof interactCallback !== "function") return;

    if (wordEl && wordEl.isConnected) {
      const word = wordEl.dataset.word || normalizeWordLocal(wordEl.textContent);
      if (!word) return;
      interactCallback({
        word,
        context: extractContext(wordEl),
        rect: wordEl.getBoundingClientRect(),
        element: wordEl
      });
      return;
    }

    if (fallbackSnapshot && fallbackSnapshot.word) {
      interactCallback({
        word: fallbackSnapshot.word,
        context: fallbackSnapshot.context,
        rect: fallbackSnapshot.rect,
        element: fallbackSnapshot.wordEl
      });
    }
  }

  function clearHoverState() {
    if (hoverTimer !== null) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    if (hoveredElement && hoveredElement.classList) {
      hoveredElement.classList.remove("sublens-word-active");
    }
    hoveredElement = null;
  }

  function handleWindowPointerDown(event) {
    if (!isRunning || options.triggerMode !== "click") return;
    if (typeof event.button === "number" && event.button !== 0) return;

    const wordEl = findWordAtPoint(event.clientX, event.clientY);
    if (!wordEl) {
      pendingClick = null;
      return;
    }

    const word = wordEl.dataset.word || normalizeWordLocal(wordEl.textContent);
    if (!word) {
      pendingClick = null;
      return;
    }

    pendingClick = {
      word,
      context: extractContext(wordEl),
      rect: wordEl.getBoundingClientRect(),
      x: event.clientX,
      y: event.clientY,
      ts: Date.now(),
      wordEl
    };

    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
  }

  function handleWindowClickSuppression(event) {
    if (!isRunning || options.triggerMode !== "click" || !pendingClick) return;
    if (Date.now() - pendingClick.ts > 1500) {
      pendingClick = null;
      return;
    }
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }
  }

  function handleWindowClick(event) {
    if (!isRunning || options.triggerMode !== "click") return;

    const liveWordEl = findWordAtPoint(event.clientX, event.clientY);
    const hasFreshPending =
      pendingClick &&
      Date.now() - pendingClick.ts <= 1500 &&
      Math.hypot(event.clientX - pendingClick.x, event.clientY - pendingClick.y) <= 12;

    if (!liveWordEl && !hasFreshPending) {
      pendingClick = null;
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    if (typeof event.stopImmediatePropagation === "function") {
      event.stopImmediatePropagation();
    }

    const snapshot = pendingClick;
    pendingClick = null;
    triggerWordInteract(liveWordEl, snapshot);
  }

  function handleWindowMouseMove(event) {
    if (!isRunning || options.triggerMode !== "hover") return;
    const now = Date.now();
    if (now - lastHoverCheckAt < HOVER_THROTTLE_MS) return;
    lastHoverCheckAt = now;

    const wordEl = findWordAtPoint(event.clientX, event.clientY);
    if (wordEl === hoveredElement) return;

    clearHoverState();
    hoveredElement = wordEl;
    if (!wordEl) return;

    if (wordEl.classList) {
      wordEl.classList.add("sublens-word-active");
    }

    hoverTimer = setTimeout(() => {
      hoverTimer = null;
      if (isRunning && options.triggerMode === "hover" && wordEl.isConnected) {
        triggerWordInteract(wordEl);
      }
    }, HOVER_DELAY_MS);
  }

  function handleViewportChange() {
    invalidateVideoCache();
    if (!isRunning) return;
    if (resizeRafId !== null) return;
    const schedule =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame
        : (fn) => setTimeout(fn, 16);
    resizeRafId = schedule(() => {
      resizeRafId = null;
      if (isRunning) {
        renderAllVideoOverlays();
      }
    });
  }

  function attachGlobalListeners() {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    window.addEventListener("pointerdown", handleWindowPointerDown, true);
    window.addEventListener("mousedown", handleWindowClickSuppression, true);
    window.addEventListener("mouseup", handleWindowClickSuppression, true);
    window.addEventListener("pointerup", handleWindowClickSuppression, true);
    window.addEventListener("click", handleWindowClick, true);
    window.addEventListener("mousemove", handleWindowMouseMove, true);
    window.addEventListener("blur", clearHoverState);
    window.addEventListener("resize", handleViewportChange, { passive: true });
    window.addEventListener("scroll", invalidateVideoCache, { capture: true, passive: true });
    window.addEventListener("message", handleBridgeMessage);
    document.addEventListener("mouseleave", clearHoverState);
    document.addEventListener("fullscreenchange", handleViewportChange);
    document.addEventListener("webkitfullscreenchange", handleViewportChange);
  }

  function detachGlobalListeners() {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    window.removeEventListener("pointerdown", handleWindowPointerDown, true);
    window.removeEventListener("mousedown", handleWindowClickSuppression, true);
    window.removeEventListener("mouseup", handleWindowClickSuppression, true);
    window.removeEventListener("pointerup", handleWindowClickSuppression, true);
    window.removeEventListener("click", handleWindowClick, true);
    window.removeEventListener("mousemove", handleWindowMouseMove, true);
    window.removeEventListener("blur", clearHoverState);
    window.removeEventListener("resize", handleViewportChange);
    window.removeEventListener("scroll", invalidateVideoCache, true);
    window.removeEventListener("message", handleBridgeMessage);
    document.removeEventListener("mouseleave", clearHoverState);
    document.removeEventListener("fullscreenchange", handleViewportChange);
    document.removeEventListener("webkitfullscreenchange", handleViewportChange);
  }

  // --- Auto-Pause Helper ---

  function pauseActiveVideo() {
    if (typeof document === "undefined") return;
    const videos = deepQuerySelectorAll(document, "video");
    for (const video of videos) {
      if (!video.paused && !video.ended && video.readyState >= 2) {
        try {
          video.pause();
          pausedBySubLens.add(video);
        } catch (_) {
          // Ignore playback control errors
        }
      }
    }
  }

  function resumeActiveVideo() {
    for (const video of pausedBySubLens) {
      try {
        if (video.isConnected && video.paused) {
          const playPromise = video.play();
          if (playPromise && typeof playPromise.catch === "function") {
            playPromise.catch(() => {});
          }
        }
      } catch (_) {
        // Ignore playback control errors
      }
    }
    pausedBySubLens.clear();
  }

  // --- Public API ---

  function start(newOptions, onWordInteract) {
    if (typeof onWordInteract === "function") {
      interactCallback = onWordInteract;
    }
    options = Object.assign({}, DEFAULT_OPTIONS, newOptions || {});

    if (isRunning) {
      updateOptions(options);
      return;
    }

    isRunning = true;
    if (typeof document !== "undefined") {
      attachGlobalListeners();
      observeRoot(document);
      if (document.documentElement) {
        walkRoots(document.documentElement);
        scanVideos(document.documentElement);
        scanRootForSubtitles(document.documentElement);
      }
      requestBridgeSync();
    }
  }

  function stop() {
    if (!isRunning) return;
    isRunning = false;

    clearHoverState();
    pendingClick = null;
    stopNetworkSyncLoop();
    if (resizeRafId !== null) {
      if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(resizeRafId);
      clearTimeout(resizeRafId);
      resizeRafId = null;
    }

    detachGlobalListeners();

    restoreAllHiddenTracks();
    for (const [video, entry] of trackedVideos.entries()) {
      entry.cleanupTrackListeners();
      removeOverlayForVideo(video);
    }
    trackedVideos.clear();

    unwrapAllWords();
    removeStylesFromAllRoots();
    stopAllObservers();

    staticBlacklist = new WeakSet();
    listenedTracks = new WeakSet();
    invalidateVideoCache();
  }

  function updateOptions(nextOptions) {
    options = Object.assign({}, options, nextOptions || {});

    if (options.triggerMode !== "hover") {
      clearHoverState();
    }
    if (options.triggerMode !== "click") {
      pendingClick = null;
    }

    if (!isRunning) return;

    if (!options.overlayMode) {
      stopNetworkSyncLoop();
      restoreAllHiddenTracks();
      for (const video of trackedVideos.keys()) {
        removeOverlayForVideo(video);
      }
    } else {
      for (const video of trackedVideos.keys()) {
        if (video.isConnected) {
          syncVideoTracks(video);
        }
      }
    }
  }

  const SubtitleDetector = {
    start,
    stop,
    updateOptions,
    pauseActiveVideo,
    resumeActiveVideo,
    tokenizeText,
    isWordAtPoint,
    isLikelyControlOrTimestamp,
    scoreSpatialCandidate
  };

  SubLens.SubtitleDetector = SubtitleDetector;

  if (typeof module !== "undefined" && module.exports) {
    module.exports = SubtitleDetector;
  }
})(typeof window !== "undefined" ? window : globalThis);
