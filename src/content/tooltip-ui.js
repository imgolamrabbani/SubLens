/**
 * SubLens — macOS Tahoe / visionOS Spatial UI ("Liquid Glass") Tooltip
 * Renders word definitions, audio pronunciation, save/bookmark toggle,
 * loading skeletons, and error states isolated inside a Shadow DOM host.
 */
(function initSubLensTooltipUI(global) {
  "use strict";

  const HOST_ID = "sublens-tooltip-host";
  const VIEWPORT_PADDING = 12;
  const ANCHOR_GAP = 10;
  const MAX_MEANINGS = 3;
  const MAX_SYNONYMS = 5;

  const STYLES = `
    :host {
      all: initial;
      position: fixed;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      z-index: 2147483647;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", sans-serif;
      color: #ffffff;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    @keyframes slSpatialInUp {
      from {
        opacity: 0;
        transform: translateY(8px) scale(0.92);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }

    @keyframes slSpatialInDown {
      from {
        opacity: 0;
        transform: translateY(-8px) scale(0.92);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }

    @keyframes slSpin {
      to {
        transform: rotate(360deg);
      }
    }

    @keyframes slShimmer {
      0% {
        background-position: -200% 0;
      }
      100% {
        background-position: 200% 0;
      }
    }

    .sl-card {
      position: fixed;
      pointer-events: auto;
      width: 344px;
      max-width: calc(100vw - 24px);
      max-height: min(432px, calc(100vh - 24px));
      overflow-y: auto;
      overscroll-behavior: contain;
      background:
        radial-gradient(240px circle at var(--mx, 50%) var(--my, 0%), rgba(255, 255, 255, 0.16), transparent 70%),
        linear-gradient(145deg, rgba(255, 255, 255, 0.13) 0%, rgba(255, 255, 255, 0.025) 45%, rgba(255, 255, 255, 0.05) 100%),
        rgba(28, 30, 38, 0.46);
      backdrop-filter: blur(36px) saturate(210%);
      -webkit-backdrop-filter: blur(36px) saturate(210%);
      border: 1px solid rgba(255, 255, 255, 0.24);
      border-radius: 22px;
      box-shadow:
        inset 0 1.5px 0 rgba(255, 255, 255, 0.38),
        inset 1px 0 0 rgba(255, 255, 255, 0.14),
        0 24px 60px rgba(0, 0, 0, 0.45),
        0 2px 10px rgba(0, 0, 0, 0.25);
      padding: 16px 18px;
      color: #ffffff;
      font-size: 13px;
      line-height: 1.5;
      display: none;
    }

    .sl-card.sl-visible {
      display: block;
    }

    .sl-card.sl-above {
      transform-origin: bottom center;
      animation: slSpatialInUp 240ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    .sl-card.sl-below {
      transform-origin: top center;
      animation: slSpatialInDown 240ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
    }

    .sl-card::-webkit-scrollbar {
      width: 4px;
    }

    .sl-card::-webkit-scrollbar-track {
      background: transparent;
    }

    .sl-card::-webkit-scrollbar-thumb {
      background: rgba(255, 255, 255, 0.24);
      border-radius: 999px;
    }

    .sl-card::-webkit-scrollbar-thumb:hover {
      background: rgba(255, 255, 255, 0.40);
    }

    .sl-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      padding-bottom: 12px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.14);
    }

    .sl-title-group {
      min-width: 0;
      flex: 1;
    }

    .sl-word {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", sans-serif;
      font-size: 21px;
      font-weight: 700;
      letter-spacing: -0.025em;
      color: #ffffff;
      line-height: 1.18;
      word-break: break-word;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.22);
    }

    .sl-phonetic {
      margin-top: 3px;
      font-size: 12px;
      color: rgba(255, 255, 255, 0.68);
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.01em;
      word-break: break-word;
    }

    .sl-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
    }

    .sl-icon-btn {
      appearance: none;
      width: 30px;
      height: 30px;
      padding: 0;
      border: 1px solid rgba(255, 255, 255, 0.22);
      background: rgba(255, 255, 255, 0.10);
      color: rgba(255, 255, 255, 0.88);
      border-radius: 999px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      font-family: inherit;
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.28),
        0 2px 8px rgba(0, 0, 0, 0.16);
      transition:
        background 180ms cubic-bezier(0.22, 1, 0.36, 1),
        border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
        color 180ms cubic-bezier(0.22, 1, 0.36, 1),
        box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1),
        transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .sl-icon-btn:hover {
      background: rgba(255, 255, 255, 0.20);
      border-color: rgba(255, 255, 255, 0.36);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.42),
        0 4px 12px rgba(0, 0, 0, 0.22);
      color: #ffffff;
      transform: scale(1.05) translateY(-1px);
    }

    .sl-icon-btn:active {
      transform: scale(0.94);
    }

    .sl-icon-btn:focus-visible {
      outline: 1.5px solid rgba(255, 255, 255, 0.85);
      outline-offset: 2px;
    }

    .sl-icon-btn svg {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
      display: block;
    }

    .sl-btn-audio.sl-playing {
      background: rgba(240, 200, 128, 0.24);
      border-color: rgba(246, 214, 152, 0.52);
      box-shadow:
        inset 0 1px 0 rgba(255, 244, 218, 0.42),
        0 4px 12px rgba(0, 0, 0, 0.20);
      color: #fde3ae;
    }

    .sl-btn-save.sl-saved {
      background: rgba(124, 214, 152, 0.24);
      border-color: rgba(154, 228, 176, 0.52);
      box-shadow:
        inset 0 1px 0 rgba(226, 255, 236, 0.40),
        0 4px 12px rgba(0, 0, 0, 0.20);
      color: #b8f2c8;
    }

    .sl-btn-save.sl-saved:hover {
      background: rgba(124, 214, 152, 0.32);
      border-color: rgba(174, 238, 194, 0.64);
      color: #d4fae0;
    }

    .sl-btn-close:hover {
      color: #ffd0d0;
      background: rgba(235, 102, 102, 0.26);
      border-color: rgba(248, 140, 140, 0.50);
      box-shadow:
        inset 0 1px 0 rgba(255, 224, 224, 0.34),
        0 4px 12px rgba(0, 0, 0, 0.22);
    }

    .sl-body {
      padding-top: 12px;
    }

    .sl-meanings {
      display: flex;
      flex-direction: column;
      gap: 11px;
    }

    .sl-meaning-item {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .sl-meaning-item + .sl-meaning-item {
      padding-top: 11px;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
    }

    .sl-sense-head {
      display: flex;
      align-items: center;
      gap: 7px;
    }

    .sl-sense-num {
      font-family: ui-monospace, "SF Mono", Menlo, monospace;
      font-variant-numeric: tabular-nums;
      font-size: 10.5px;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.48);
      letter-spacing: 0.03em;
      user-select: none;
    }

    .sl-pos-label {
      display: inline-flex;
      align-items: center;
      padding: 2px 9px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.10);
      border: 1px solid rgba(255, 255, 255, 0.18);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22);
      font-size: 10.5px;
      font-weight: 600;
      letter-spacing: 0.02em;
      text-transform: lowercase;
      color: rgba(255, 255, 255, 0.90);
      line-height: 1.3;
    }

    .sl-definition {
      margin: 0;
      font-size: 13.5px;
      line-height: 1.5;
      color: rgba(255, 255, 255, 0.95);
    }

    .sl-example {
      margin: 1px 0 0;
      padding: 8px 12px;
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 14px;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
      font-size: 12.5px;
      font-style: italic;
      color: rgba(255, 255, 255, 0.68);
      line-height: 1.46;
    }

    .sl-synonyms {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 5px;
      margin-top: 2px;
    }

    .sl-syn-label {
      font-size: 11px;
      font-weight: 500;
      color: rgba(255, 255, 255, 0.56);
      margin-right: 2px;
    }

    .sl-syn-link {
      appearance: none;
      border: 1px solid rgba(255, 255, 255, 0.18);
      background: rgba(255, 255, 255, 0.09);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.20);
      color: rgba(255, 255, 255, 0.88);
      border-radius: 999px;
      padding: 2px 10px;
      font-size: 11px;
      font-weight: 500;
      font-family: inherit;
      line-height: 1.42;
      cursor: default;
      transition:
        background 180ms cubic-bezier(0.22, 1, 0.36, 1),
        border-color 180ms cubic-bezier(0.22, 1, 0.36, 1),
        color 180ms cubic-bezier(0.22, 1, 0.36, 1),
        box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1),
        transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .sl-syn-link.sl-syn-clickable {
      cursor: pointer;
    }

    .sl-syn-link.sl-syn-clickable:hover {
      background: rgba(255, 255, 255, 0.20);
      border-color: rgba(255, 255, 255, 0.34);
      box-shadow:
        inset 0 1px 0 rgba(255, 255, 255, 0.34),
        0 3px 8px rgba(0, 0, 0, 0.18);
      color: #ffffff;
      transform: scale(1.05) translateY(-1px);
    }

    .sl-syn-link.sl-syn-clickable:active {
      transform: scale(0.95);
    }

    .sl-syn-link.sl-syn-clickable:focus-visible {
      outline: 1.5px solid rgba(255, 255, 255, 0.85);
      outline-offset: 2px;
    }

    .sl-loading {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 2px 0;
    }

    .sl-loading-row {
      display: flex;
      align-items: center;
      gap: 9px;
      color: rgba(255, 255, 255, 0.72);
      font-size: 12.5px;
    }

    .sl-spinner {
      width: 15px;
      height: 15px;
      border-radius: 50%;
      border: 1.75px solid rgba(255, 255, 255, 0.20);
      border-top-color: #ffffff;
      animation: slSpin 0.72s linear infinite;
      flex-shrink: 0;
    }

    .sl-skeleton {
      height: 10px;
      border-radius: 999px;
      background: linear-gradient(
        90deg,
        rgba(255, 255, 255, 0.08) 25%,
        rgba(255, 255, 255, 0.20) 50%,
        rgba(255, 255, 255, 0.08) 75%
      );
      background-size: 200% 100%;
      animation: slShimmer 1.3s ease-in-out infinite;
    }

    .sl-skeleton.sl-w-85 { width: 85%; }
    .sl-skeleton.sl-w-60 { width: 60%; }

    .sl-error-box {
      display: flex;
      align-items: flex-start;
      gap: 9px;
      padding: 10px 12px;
      border-radius: 14px;
      background: rgba(235, 102, 102, 0.16);
      border: 1px solid rgba(248, 140, 140, 0.34);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.16);
      color: #ffe2e2;
      font-size: 12.5px;
      line-height: 1.48;
    }

    .sl-error-icon {
      width: 15px;
      height: 15px;
      flex-shrink: 0;
      margin-top: 2px;
      color: #ff9c9c;
    }
  `;

  let host = null;
  let shadow = null;
  let card = null;
  let visible = false;
  let lastRect = null;
  let currentData = null;
  let currentContext = "";
  let currentSavedState = false;
  let saveButtonEl = null;
  let audioButtonEl = null;
  let activeAudio = null;
  let ignoreOutsideClickUntil = 0;
  let listenersAttached = false;

  const closeCallbacks = new Set();
  const saveToggleCallbacks = new Set();
  const synonymClickCallbacks = new Set();

  function getFullscreenElement() {
    if (typeof document === "undefined") return null;
    let fs =
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement ||
      null;

    let depth = 0;
    while (fs && fs.shadowRoot && depth < 16) {
      const innerFs = fs.shadowRoot.fullscreenElement || fs.shadowRoot.webkitFullscreenElement || null;
      if (!innerFs || innerFs === fs) break;
      fs = innerFs;
      depth += 1;
    }

    return fs;
  }

  function getMountTarget() {
    if (typeof document === "undefined") return null;
    const fs = getFullscreenElement();
    if (fs) {
      const tag = typeof fs.tagName === "string" ? fs.tagName.toUpperCase() : "";
      if (tag !== "VIDEO" && tag !== "IFRAME") {
        return fs;
      }
    }
    return document.body || document.documentElement;
  }

  function ensureHost() {
    if (typeof document === "undefined") return null;

    if (!host) {
      host = document.getElementById(HOST_ID);
      if (!host) {
        host = document.createElement("div");
        host.id = HOST_ID;
      }
      host.style.cssText =
        "all: initial; position: fixed; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647; pointer-events: none; border: 0; margin: 0; padding: 0; background: transparent;";

      shadow = host.shadowRoot || host.attachShadow({ mode: "open" });
      shadow.textContent = "";

      const styleEl = document.createElement("style");
      styleEl.textContent = STYLES;
      shadow.appendChild(styleEl);

      card = document.createElement("div");
      card.className = "sl-card";
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-label", "SubLens Word Definition");

      // Prevent clicks/taps inside the tooltip from toggling video play/pause underneath.
      const stopBubble = (e) => {
        e.stopPropagation();
      };
      card.addEventListener("click", stopBubble);
      card.addEventListener("mousedown", stopBubble);
      card.addEventListener("pointerdown", stopBubble);
      card.addEventListener("dblclick", stopBubble);

      // Live spatial pointer-tracked specular highlight across the glass sheet.
      card.addEventListener("pointermove", (e) => {
        const bounds = card.getBoundingClientRect();
        card.style.setProperty("--mx", Math.round(e.clientX - bounds.left) + "px");
        card.style.setProperty("--my", Math.round(e.clientY - bounds.top) + "px");
      });
      card.addEventListener("pointerleave", () => {
        card.style.setProperty("--mx", "50%");
        card.style.setProperty("--my", "0%");
      });

      shadow.appendChild(card);
    }

    const target = getMountTarget();
    if (target && host.parentNode !== target) {
      target.appendChild(host);
    }

    attachGlobalListeners();
    return card;
  }

  function attachGlobalListeners() {
    if (listenersAttached || typeof document === "undefined") return;
    listenersAttached = true;

    document.addEventListener("keydown", handleDocumentKeyDown, true);
    document.addEventListener("pointerdown", handleOutsidePointerDown, true);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange);
    if (typeof window !== "undefined") {
      window.addEventListener("resize", handleWindowResize, { passive: true });
    }
  }

  function handleWindowResize() {
    if (visible && lastRect) {
      positionCard(lastRect);
    }
  }

  function handleFullscreenChange() {
    if (!host) return;
    const target = getMountTarget();
    if (target && host.parentNode !== target) {
      target.appendChild(host);
    }
    if (visible && lastRect) {
      positionCard(lastRect);
    }
  }

  function handleDocumentKeyDown(e) {
    if (!visible) return;
    if (e.key === "Escape") {
      dismissByUser();
    }
  }

  function handleOutsidePointerDown(e) {
    if (!visible) return;
    if (Date.now() < ignoreOutsideClickUntil) return;

    const path = typeof e.composedPath === "function" ? e.composedPath() : [];
    if (host && path.includes(host)) {
      return;
    }

    for (let i = 0; i < path.length; i += 1) {
      const node = path[i];
      if (node && node.classList && node.classList.contains("sublens-word")) {
        return;
      }
    }

    const origin = path[0] || e.target;
    if (
      (origin && typeof origin.closest === "function" && origin.closest(".sublens-word")) ||
      (e.target && typeof e.target.closest === "function" && e.target.closest(".sublens-word"))
    ) {
      return;
    }

    if (
      typeof e.clientX === "number" &&
      typeof e.clientY === "number" &&
      global.SubLens &&
      global.SubLens.SubtitleDetector &&
      typeof global.SubLens.SubtitleDetector.isWordAtPoint === "function" &&
      global.SubLens.SubtitleDetector.isWordAtPoint(e.clientX, e.clientY)
    ) {
      return;
    }

    dismissByUser();
  }

  function dismissByUser() {
    if (!visible) return;
    hide();
    closeCallbacks.forEach((cb) => {
      try {
        cb();
      } catch (_) {
        // Ignore callback errors so other listeners still run.
      }
    });
  }

  function createSvgElement(pathDefs, viewBox) {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", viewBox || "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.5");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    pathDefs.forEach((def) => {
      const el = document.createElementNS(ns, def.tag || "path");
      Object.keys(def.attrs).forEach((attr) => {
        el.setAttribute(attr, def.attrs[attr]);
      });
      svg.appendChild(el);
    });

    return svg;
  }

  function createSpeakerIcon() {
    return createSvgElement([
      { tag: "polygon", attrs: { points: "11 5 6 9 2 9 2 15 6 15 11 19 11 5" } },
      { tag: "path", attrs: { d: "M15.54 8.46a5 5 0 0 1 0 7.07" } },
      { tag: "path", attrs: { d: "M18.8 5.2a9.5 9.5 0 0 1 0 13.6" } }
    ]);
  }

  function createBookmarkIcon(filled) {
    return createSvgElement([
      {
        tag: "path",
        attrs: {
          d: "M18.5 21L12 16.5L5.5 21V5a1.5 1.5 0 0 1 1.5-1.5h10A1.5 1.5 0 0 1 18.5 5v16z",
          fill: filled ? "currentColor" : "none"
        }
      }
    ]);
  }

  function createCloseIcon() {
    return createSvgElement([
      { tag: "line", attrs: { x1: "17.5", y1: "6.5", x2: "6.5", y2: "17.5" } },
      { tag: "line", attrs: { x1: "6.5", y1: "6.5", x2: "17.5", y2: "17.5" } }
    ]);
  }

  function createAlertIcon() {
    return createSvgElement([
      { tag: "circle", attrs: { cx: "12", cy: "12", r: "9.5" } },
      { tag: "line", attrs: { x1: "12", y1: "8", x2: "12", y2: "12.5" } },
      { tag: "line", attrs: { x1: "12", y1: "16", x2: "12.01", y2: "16" } }
    ]);
  }

  function stopActiveAudio() {
    if (activeAudio) {
      try {
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch (_) {
        // Ignore cleanup errors.
      }
      activeAudio = null;
    }

    if (typeof window !== "undefined" && window.speechSynthesis) {
      try {
        window.speechSynthesis.cancel();
      } catch (_) {
        // Ignore speechSynthesis errors.
      }
    }

    if (audioButtonEl) {
      audioButtonEl.classList.remove("sl-playing");
    }
  }

  function speakWithSpeechSynthesis(word) {
    if (
      typeof window === "undefined" ||
      !window.speechSynthesis ||
      typeof SpeechSynthesisUtterance === "undefined" ||
      !word
    ) {
      if (audioButtonEl) audioButtonEl.classList.remove("sl-playing");
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(word);
      utterance.lang = "en-US";
      utterance.rate = 0.95;
      utterance.onend = () => {
        if (audioButtonEl) audioButtonEl.classList.remove("sl-playing");
      };
      utterance.onerror = () => {
        if (audioButtonEl) audioButtonEl.classList.remove("sl-playing");
      };
      if (audioButtonEl) audioButtonEl.classList.add("sl-playing");
      window.speechSynthesis.speak(utterance);
    } catch (_) {
      if (audioButtonEl) audioButtonEl.classList.remove("sl-playing");
    }
  }

  function playPronunciation(audioUrl, word) {
    stopActiveAudio();

    const cleanUrl =
      typeof audioUrl === "string" && audioUrl.trim()
        ? audioUrl.trim().startsWith("//")
          ? "https:" + audioUrl.trim()
          : audioUrl.trim()
        : "";

    if (!cleanUrl || typeof Audio === "undefined") {
      speakWithSpeechSynthesis(word);
      return;
    }

    try {
      const audio = new Audio(cleanUrl);
      activeAudio = audio;
      if (audioButtonEl) audioButtonEl.classList.add("sl-playing");

      const fallback = () => {
        if (activeAudio === audio) {
          activeAudio = null;
        }
        speakWithSpeechSynthesis(word);
      };

      audio.addEventListener("ended", () => {
        if (activeAudio === audio) {
          activeAudio = null;
        }
        if (audioButtonEl) audioButtonEl.classList.remove("sl-playing");
      });

      audio.addEventListener("error", fallback, { once: true });

      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(fallback);
      }
    } catch (_) {
      speakWithSpeechSynthesis(word);
    }
  }

  function updateSaveButtonVisual(isSaved) {
    if (!saveButtonEl) return;
    currentSavedState = Boolean(isSaved);
    saveButtonEl.classList.toggle("sl-saved", currentSavedState);
    saveButtonEl.setAttribute("aria-pressed", currentSavedState ? "true" : "false");
    saveButtonEl.setAttribute(
      "aria-label",
      currentSavedState ? "Saved to Vocabulary (click to remove)" : "Save to Vocabulary"
    );
    saveButtonEl.title = currentSavedState ? "Saved to Vocabulary (click to remove)" : "Save to Vocabulary";
    saveButtonEl.textContent = "";
    saveButtonEl.appendChild(createBookmarkIcon(currentSavedState));
  }

  function createCloseButton() {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "sl-icon-btn sl-btn-close";
    btn.setAttribute("aria-label", "Close definition");
    btn.title = "Close (Esc)";
    btn.appendChild(createCloseIcon());
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      dismissByUser();
    });
    return btn;
  }

  function createHeader(word, phonetic, options) {
    const header = document.createElement("div");
    header.className = "sl-header";

    const titleGroup = document.createElement("div");
    titleGroup.className = "sl-title-group";

    const wordEl = document.createElement("h3");
    wordEl.className = "sl-word";
    wordEl.textContent = word || "";
    titleGroup.appendChild(wordEl);

    if (phonetic) {
      const phoneticEl = document.createElement("div");
      phoneticEl.className = "sl-phonetic";
      phoneticEl.textContent = phonetic;
      titleGroup.appendChild(phoneticEl);
    }

    const actions = document.createElement("div");
    actions.className = "sl-actions";

    if (options && options.showAudio) {
      const audioBtn = document.createElement("button");
      audioBtn.type = "button";
      audioBtn.className = "sl-icon-btn sl-btn-audio";
      audioBtn.setAttribute("aria-label", "Play pronunciation");
      audioBtn.title = "Pronounce";
      audioBtn.appendChild(createSpeakerIcon());
      audioBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        playPronunciation(options.audioUrl, word);
      });
      audioButtonEl = audioBtn;
      actions.appendChild(audioBtn);
    } else {
      audioButtonEl = null;
    }

    if (options && options.showSave) {
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "sl-icon-btn sl-btn-save";
      saveButtonEl = saveBtn;
      updateSaveButtonVisual(Boolean(options.isSaved));

      saveBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextSaved = !currentSavedState;
        updateSaveButtonVisual(nextSaved);
        saveToggleCallbacks.forEach((cb) => {
          try {
            cb(currentData, currentContext, nextSaved);
          } catch (_) {
            // Ignore callback errors.
          }
        });
      });

      actions.appendChild(saveBtn);
    } else {
      saveButtonEl = null;
    }

    actions.appendChild(createCloseButton());

    header.appendChild(titleGroup);
    header.appendChild(actions);
    return header;
  }

  function normalizeRect(rect) {
    const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
    const vh = typeof window !== "undefined" ? window.innerHeight : 768;

    if (!rect || typeof rect.top !== "number" || typeof rect.left !== "number") {
      return {
        top: vh * 0.68,
        bottom: vh * 0.68 + 24,
        left: vw * 0.5 - 20,
        right: vw * 0.5 + 20,
        width: 40,
        height: 24
      };
    }

    const width = typeof rect.width === "number" ? rect.width : Math.max(0, (rect.right || rect.left) - rect.left);
    const height = typeof rect.height === "number" ? rect.height : Math.max(0, (rect.bottom || rect.top) - rect.top);
    const bottom = typeof rect.bottom === "number" ? rect.bottom : rect.top + height;
    const right = typeof rect.right === "number" ? rect.right : rect.left + width;

    return {
      top: rect.top,
      bottom,
      left: rect.left,
      right,
      width,
      height
    };
  }

  function positionCard(rect) {
    if (!card || typeof window === "undefined") return;

    const anchor = normalizeRect(rect);
    const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
    const vh = window.innerHeight || document.documentElement.clientHeight || 768;

    card.classList.remove("sl-above", "sl-below");
    card.classList.add("sl-visible");

    // Measure layout dimensions without animation distortion.
    const cardWidth = card.offsetWidth || Math.min(344, vw - VIEWPORT_PADDING * 2);
    const cardHeight = card.offsetHeight || 180;

    let left = anchor.left + anchor.width / 2 - cardWidth / 2;
    const maxLeft = Math.max(VIEWPORT_PADDING, vw - cardWidth - VIEWPORT_PADDING);
    left = Math.max(VIEWPORT_PADDING, Math.min(left, maxLeft));

    let top = anchor.top - cardHeight - ANCHOR_GAP;
    let placement = "above";

    if (top < VIEWPORT_PADDING) {
      const belowTop = anchor.bottom + ANCHOR_GAP;
      if (belowTop + cardHeight <= vh - VIEWPORT_PADDING || anchor.top < vh / 2) {
        top = belowTop;
        placement = "below";
      }
    }

    const maxTop = Math.max(VIEWPORT_PADDING, vh - cardHeight - VIEWPORT_PADDING);
    top = Math.max(VIEWPORT_PADDING, Math.min(top, maxTop));

    card.style.left = Math.round(left) + "px";
    card.style.top = Math.round(top) + "px";
    card.classList.add(placement === "above" ? "sl-above" : "sl-below");
  }

  function markJustOpened() {
    ignoreOutsideClickUntil = Date.now() + 80;
  }

  function showLoading(word, rect) {
    const cardEl = ensureHost();
    if (!cardEl) return;

    stopActiveAudio();
    currentData = null;
    currentContext = "";
    currentSavedState = false;
    lastRect = rect || null;
    visible = true;
    markJustOpened();

    cardEl.textContent = "";
    cardEl.appendChild(createHeader(word || "Loading...", "", { showAudio: false, showSave: false }));

    const body = document.createElement("div");
    body.className = "sl-body";

    const loading = document.createElement("div");
    loading.className = "sl-loading";

    const row = document.createElement("div");
    row.className = "sl-loading-row";

    const spinner = document.createElement("div");
    spinner.className = "sl-spinner";

    const status = document.createElement("span");
    status.textContent = word ? `Looking up "${word}"...` : "Looking up definition...";

    row.appendChild(spinner);
    row.appendChild(status);

    const skel1 = document.createElement("div");
    skel1.className = "sl-skeleton sl-w-85";

    const skel2 = document.createElement("div");
    skel2.className = "sl-skeleton sl-w-60";

    loading.appendChild(row);
    loading.appendChild(skel1);
    loading.appendChild(skel2);
    body.appendChild(loading);
    cardEl.appendChild(body);

    positionCard(rect);
  }

  function showDefinition(data, context, rect, isSaved) {
    const cardEl = ensureHost();
    if (!cardEl) return;

    stopActiveAudio();
    const safeData = data || {};
    currentData = safeData;
    currentContext = typeof context === "string" ? context : "";
    currentSavedState = Boolean(isSaved);
    lastRect = rect || null;
    visible = true;
    markJustOpened();

    cardEl.textContent = "";
    cardEl.appendChild(
      createHeader(safeData.word || "", safeData.phonetic || "", {
        showAudio: true,
        audioUrl: safeData.audioUrl || "",
        showSave: true,
        isSaved: currentSavedState
      })
    );

    const body = document.createElement("div");
    body.className = "sl-body";

    const meaningsList = Array.isArray(safeData.meanings)
      ? safeData.meanings.slice(0, MAX_MEANINGS)
      : [];

    if (meaningsList.length === 0) {
      const empty = document.createElement("p");
      empty.className = "sl-definition";
      empty.textContent = "No definitions available for this word.";
      body.appendChild(empty);
    } else {
      const container = document.createElement("div");
      container.className = "sl-meanings";

      let senseIndex = 0;
      meaningsList.forEach((m) => {
        if (!m || !m.definition) return;
        senseIndex += 1;
        const item = document.createElement("div");
        item.className = "sl-meaning-item";

        const senseHead = document.createElement("div");
        senseHead.className = "sl-sense-head";

        const senseNum = document.createElement("span");
        senseNum.className = "sl-sense-num";
        senseNum.textContent = String(senseIndex).padStart(2, "0");
        senseHead.appendChild(senseNum);

        if (m.partOfSpeech) {
          const pos = document.createElement("span");
          pos.className = "sl-pos-label";
          pos.textContent = m.partOfSpeech;
          senseHead.appendChild(pos);
        }

        item.appendChild(senseHead);

        const def = document.createElement("p");
        def.className = "sl-definition";
        def.textContent = m.definition;
        item.appendChild(def);

        if (m.example) {
          const ex = document.createElement("p");
          ex.className = "sl-example";
          ex.textContent = `"${m.example}"`;
          item.appendChild(ex);
        }

        const synonyms = Array.isArray(m.synonyms) ? m.synonyms.filter(Boolean).slice(0, MAX_SYNONYMS) : [];
        if (synonyms.length > 0) {
          const synWrap = document.createElement("div");
          synWrap.className = "sl-synonyms";

          const synLabel = document.createElement("span");
          synLabel.className = "sl-syn-label";
          synLabel.textContent = "Syn.";
          synWrap.appendChild(synLabel);

          synonyms.forEach((syn) => {
            const link = document.createElement("button");
            link.type = "button";
            link.className = "sl-syn-link";
            if (synonymClickCallbacks.size > 0) {
              link.classList.add("sl-syn-clickable");
            }
            link.textContent = syn;
            link.addEventListener("click", (e) => {
              e.stopPropagation();
              if (synonymClickCallbacks.size === 0) return;
              const linkRect = link.getBoundingClientRect();
              synonymClickCallbacks.forEach((cb) => {
                try {
                  cb(syn, currentContext, linkRect);
                } catch (_) {
                  // Ignore callback errors.
                }
              });
            });
            synWrap.appendChild(link);
          });

          item.appendChild(synWrap);
        }

        container.appendChild(item);
      });

      body.appendChild(container);
    }

    cardEl.appendChild(body);
    positionCard(rect);
  }

  function showError(word, message, rect) {
    const cardEl = ensureHost();
    if (!cardEl) return;

    stopActiveAudio();
    currentData = null;
    currentContext = "";
    currentSavedState = false;
    lastRect = rect || null;
    visible = true;
    markJustOpened();

    cardEl.textContent = "";
    cardEl.appendChild(createHeader(word || "Lookup Error", "", { showAudio: false, showSave: false }));

    const body = document.createElement("div");
    body.className = "sl-body";

    const errBox = document.createElement("div");
    errBox.className = "sl-error-box";

    const icon = createAlertIcon();
    icon.classList.add("sl-error-icon");

    const msg = document.createElement("div");
    msg.textContent = message || "Could not find a definition for this word.";

    errBox.appendChild(icon);
    errBox.appendChild(msg);
    body.appendChild(errBox);
    cardEl.appendChild(body);

    positionCard(rect);
  }

  function hide() {
    stopActiveAudio();
    visible = false;
    lastRect = null;
    if (card) {
      card.classList.remove("sl-visible", "sl-above", "sl-below");
    }
  }

  function isVisible() {
    return visible;
  }

  function onClose(cb) {
    if (typeof cb !== "function") return () => {};
    closeCallbacks.add(cb);
    return () => closeCallbacks.delete(cb);
  }

  function onSaveToggle(cb) {
    if (typeof cb !== "function") return () => {};
    saveToggleCallbacks.add(cb);
    return () => saveToggleCallbacks.delete(cb);
  }

  function onSynonymClick(cb) {
    if (typeof cb !== "function") return () => {};
    synonymClickCallbacks.add(cb);
    return () => synonymClickCallbacks.delete(cb);
  }

  function setSaved(isSaved) {
    updateSaveButtonVisual(Boolean(isSaved));
  }

  const TooltipUI = {
    showLoading,
    showDefinition,
    showError,
    hide,
    isVisible,
    onClose,
    onSaveToggle,
    onSynonymClick,
    setSaved
  };

  global.SubLens = global.SubLens || {};
  global.SubLens.TooltipUI = TooltipUI;
})(typeof window !== "undefined" ? window : globalThis);
