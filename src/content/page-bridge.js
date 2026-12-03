(function (global) {
  "use strict";

  const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;
  const MAX_CACHED_TRACKS = 16;
  const URL_SUBTITLE_REGEX = /\.(vtt|srt)(?:[?#]|$)/i;
  const CONTENT_TYPE_SUBTITLE_REGEX = /\b(?:text\/vtt|application\/x-subrip|text\/srt)\b/i;
  const TIMING_LINE_REGEX =
    /^(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d+):)?(\d{2}):(\d{2})[.,](\d{3})(?:\s+.*)?$/;

  function decodeSubtitleEntities(str) {
    return str
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&nbsp;/gi, " ")
      .replace(/&#(\d+);/g, (_, dec) => {
        const code = Number(dec);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
      })
      .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
        const code = parseInt(hex, 16);
        return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : _;
      });
  }

  function cleanCueText(rawText) {
    if (typeof rawText !== "string") return "";
    const withNewlines = rawText.replace(/<br\s*\/?>/gi, "\n");
    const stripped = withNewlines.replace(/<[^>]+>/g, "");
    const decoded = decodeSubtitleEntities(stripped);
    return decoded
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .join("\n")
      .trim();
  }

  function parseTimestamp(hours, minutes, seconds, millis) {
    const h = hours ? Number(hours) : 0;
    const m = Number(minutes);
    const s = Number(seconds);
    const ms = Number(millis);
    if (
      !Number.isFinite(h) ||
      !Number.isFinite(m) ||
      !Number.isFinite(s) ||
      !Number.isFinite(ms)
    ) {
      return NaN;
    }
    return h * 3600 + m * 60 + s + ms / 1000;
  }

  /**
   * Lightweight WebVTT and SubRip (.srt) parser.
   *
   * @param {string} rawText
   * @param {"vtt" | "srt"} [hintFormat]
   * @returns {Array<{ start: number, end: number, text: string }>}
   */
  function parseSubtitles(rawText, hintFormat) {
    if (typeof rawText !== "string" || !rawText) return [];

    const normalized = rawText
      .replace(/^\uFEFF/, "")
      .replace(/\r\n/g, "\n")
      .replace(/\r/g, "\n");

    if (!normalized.includes("-->")) return [];

    const head = normalized.slice(0, 256).trimStart();
    const format =
      hintFormat === "vtt" || /^WEBVTT(?:\s|$)/m.test(head) ? "vtt" : "srt";

    const blocks = normalized.split(/\n{2,}/);
    const cues = [];

    for (const block of blocks) {
      const trimmedBlock = block.trim();
      if (!trimmedBlock) continue;

      if (
        format === "vtt" &&
        /^(?:WEBVTT|NOTE|STYLE|REGION)(?:\s|$)/i.test(trimmedBlock)
      ) {
        continue;
      }

      const lines = trimmedBlock.split("\n");
      let timingIdx = -1;
      let timingMatch = null;

      for (let i = 0; i < lines.length; i++) {
        const candidate = lines[i].trim();
        const match = TIMING_LINE_REGEX.exec(candidate);
        if (match) {
          timingIdx = i;
          timingMatch = match;
          break;
        }
      }

      if (timingIdx === -1 || !timingMatch) continue;

      const start = parseTimestamp(
        timingMatch[1],
        timingMatch[2],
        timingMatch[3],
        timingMatch[4]
      );
      const end = parseTimestamp(
        timingMatch[5],
        timingMatch[6],
        timingMatch[7],
        timingMatch[8]
      );

      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        continue;
      }

      const textLines = lines.slice(timingIdx + 1).join("\n");
      const text = cleanCueText(textLines);
      if (!text) continue;

      cues.push({ start, end, text });
    }

    cues.sort((a, b) => a.start - b.start || a.end - b.end);
    return cues;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { parseSubtitles, cleanCueText };
  }

  if (typeof window === "undefined") {
    return;
  }

  if (window.__sublensPageBridgeLoaded) {
    return;
  }
  window.__sublensPageBridgeLoaded = true;

  const BRIDGE_SOURCE = "sublens-page-bridge";
  const ISOLATED_SOURCE = "sublens-isolated";
  const BRIDGE_VERSION = 1;

  const recentTracks = new Map(); // trackId -> { type, payload }
  const closedShadowRoots = [];
  let trackCounter = 0;

  function postBridgeMessage(type, payload) {
    try {
      window.postMessage(
        {
          source: BRIDGE_SOURCE,
          version: BRIDGE_VERSION,
          type,
          payload
        },
        "*"
      );
    } catch (_) {
      // Never throw into page context
    }
  }

  function cacheAndPostTrack(trackId, type, payload) {
    if (recentTracks.has(trackId)) {
      recentTracks.delete(trackId);
    }
    recentTracks.set(trackId, { type, payload });
    while (recentTracks.size > MAX_CACHED_TRACKS) {
      const oldestKey = recentTracks.keys().next().value;
      recentTracks.delete(oldestKey);
    }
    postBridgeMessage(type, payload);
  }

  function detectFormat(url, contentType, rawText) {
    if (/text\/vtt/i.test(contentType) || /\.vtt(?:[?#]|$)/i.test(url)) {
      return "vtt";
    }
    if (
      /(?:application\/x-subrip|text\/srt)/i.test(contentType) ||
      /\.srt(?:[?#]|$)/i.test(url)
    ) {
      return "srt";
    }
    const head = (rawText || "").replace(/^\uFEFF/, "").trimStart().slice(0, 64);
    return /^WEBVTT(?:\s|$)/.test(head) ? "vtt" : "srt";
  }

  function inferLabelFromUrl(url) {
    if (!url) return { label: "", language: "" };
    try {
      const parsed = new URL(url, window.location.href);
      const parts = parsed.pathname.split("/").filter(Boolean);
      const file = parts[parts.length - 1] || "";
      const langMatch = file.match(/(?:^|[._-])([a-z]{2,3})(?:-[A-Za-z]{2,4})?\.(?:vtt|srt)$/i);
      return {
        label: file.replace(/\.(vtt|srt)$/i, ""),
        language: langMatch ? langMatch[1].toLowerCase() : ""
      };
    } catch (_) {
      return { label: "", language: "" };
    }
  }

  function isSubtitleResponse(url, contentType) {
    return (
      (typeof url === "string" && URL_SUBTITLE_REGEX.test(url)) ||
      (typeof contentType === "string" && CONTENT_TYPE_SUBTITLE_REGEX.test(contentType))
    );
  }

  function handleSubtitlePayload(url, contentType, rawText) {
    try {
      if (typeof rawText !== "string" || !rawText || rawText.length > MAX_PAYLOAD_BYTES) {
        return;
      }
      const format = detectFormat(url, contentType, rawText);
      const cues = parseSubtitles(rawText, format);
      if (!cues || cues.length === 0) return;

      const inferred = inferLabelFromUrl(url);
      const trackId = "net_" + (url || "inline_" + ++trackCounter);
      cacheAndPostTrack(trackId, "SUBTITLE_TRACK", {
        trackId,
        url: url || "",
        format,
        language: inferred.language,
        label: inferred.label,
        cues,
        fetchedAt: Date.now()
      });
    } catch (_) {
      // Ignore malformed payloads
    }
  }

  // --- Passive fetch() hook ---
  try {
    if (typeof window.fetch === "function") {
      const origFetch = window.fetch;
      window.fetch = function sublensFetch(input) {
        const promise = origFetch.apply(this, arguments);
        try {
          const reqUrl =
            typeof input === "string"
              ? input
              : input && typeof input.url === "string"
              ? input.url
              : "";

          if (promise && typeof promise.then === "function") {
            promise
              .then((res) => {
                try {
                  if (!res || !res.ok || res.type === "opaque" || res.bodyUsed) {
                    return;
                  }
                  const finalUrl = res.url || reqUrl || "";
                  const contentType =
                    (res.headers && res.headers.get && res.headers.get("content-type")) ||
                    "";
                  if (!isSubtitleResponse(finalUrl, contentType)) {
                    return;
                  }
                  const contentLength =
                    res.headers && res.headers.get && res.headers.get("content-length");
                  if (contentLength && Number(contentLength) > MAX_PAYLOAD_BYTES) {
                    return;
                  }
                  res
                    .clone()
                    .text()
                    .then((text) => {
                      handleSubtitlePayload(finalUrl, contentType, text);
                    })
                    .catch(() => {});
                } catch (_) {
                  // Ignore inspection errors
                }
              })
              .catch(() => {});
          }
        } catch (_) {
          // Never block original fetch
        }
        return promise;
      };
    }
  } catch (_) {
    // Ignore read-only fetch
  }

  // --- Passive XMLHttpRequest hook ---
  try {
    if (typeof XMLHttpRequest !== "undefined" && XMLHttpRequest.prototype) {
      const xhrMetaMap = new WeakMap();
      const origOpen = XMLHttpRequest.prototype.open;
      const origSend = XMLHttpRequest.prototype.send;

      XMLHttpRequest.prototype.open = function sublensXhrOpen(method, url) {
        try {
          xhrMetaMap.set(this, {
            method: method ? String(method) : "GET",
            url: url ? String(url) : ""
          });
        } catch (_) {
          // Ignore WeakMap error
        }
        return origOpen.apply(this, arguments);
      };

      XMLHttpRequest.prototype.send = function sublensXhrSend() {
        try {
          this.addEventListener(
            "load",
            function onSublensXhrLoad() {
              try {
                if (this.status < 200 || this.status >= 300) return;
                const meta = xhrMetaMap.get(this) || {};
                const finalUrl = this.responseURL || meta.url || "";
                const contentType =
                  (typeof this.getResponseHeader === "function" &&
                    this.getResponseHeader("content-type")) ||
                  "";
                if (!isSubtitleResponse(finalUrl, contentType)) return;

                let text = "";
                if (this.responseType === "" || this.responseType === "text") {
                  text = typeof this.responseText === "string" ? this.responseText : "";
                } else if (
                  this.responseType === "arraybuffer" &&
                  this.response &&
                  this.response.byteLength <= MAX_PAYLOAD_BYTES &&
                  typeof TextDecoder !== "undefined"
                ) {
                  text = new TextDecoder().decode(this.response);
                }

                if (text) {
                  handleSubtitlePayload(finalUrl, contentType, text);
                }
              } catch (_) {
                // Ignore response read error
              }
            },
            { once: true }
          );
        } catch (_) {
          // Never interfere with send
        }
        return origSend.apply(this, arguments);
      };
    }
  } catch (_) {
    // Ignore read-only XHR
  }

  // --- Passive HTMLMediaElement.addTextTrack & TextTrack.addCue hooks ---
  try {
    const trackMetaMap = new WeakMap();
    const cueBuffers = new Map(); // trackId -> { meta, cues, timer }

    function flushCueBuffer(trackId) {
      const entry = cueBuffers.get(trackId);
      if (!entry) return;
      cueBuffers.delete(trackId);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      if (entry.cues.length === 0) return;

      const existing = recentTracks.get(trackId);
      const mergedCues = existing && existing.payload && Array.isArray(existing.payload.cues)
        ? existing.payload.cues.concat(entry.cues)
        : entry.cues;

      cacheAndPostTrack(trackId, "TEXT_TRACK_CUES", {
        trackId,
        kind: entry.meta.kind,
        label: entry.meta.label,
        language: entry.meta.language,
        cues: mergedCues
      });
    }

    if (
      typeof HTMLMediaElement !== "undefined" &&
      HTMLMediaElement.prototype &&
      typeof HTMLMediaElement.prototype.addTextTrack === "function"
    ) {
      const origAddTextTrack = HTMLMediaElement.prototype.addTextTrack;
      HTMLMediaElement.prototype.addTextTrack = function sublensAddTextTrack(
        kind,
        label,
        language
      ) {
        const track = origAddTextTrack.apply(this, arguments);
        try {
          if (track) {
            trackMetaMap.set(track, {
              trackId: "tt_" + ++trackCounter,
              kind: kind || track.kind || "subtitles",
              label: label || track.label || "",
              language: language || track.language || ""
            });
          }
        } catch (_) {
          // Ignore tracking error
        }
        return track;
      };
    }

    if (
      typeof TextTrack !== "undefined" &&
      TextTrack.prototype &&
      typeof TextTrack.prototype.addCue === "function"
    ) {
      const origAddCue = TextTrack.prototype.addCue;
      TextTrack.prototype.addCue = function sublensAddCue(cue) {
        const result = origAddCue.apply(this, arguments);
        try {
          let meta = trackMetaMap.get(this);
          if (!meta) {
            meta = {
              trackId: "tt_" + ++trackCounter,
              kind: this.kind || "subtitles",
              label: this.label || "",
              language: this.language || ""
            };
            trackMetaMap.set(this, meta);
          }

          if (meta.kind === "metadata" || meta.kind === "chapters") {
            return result;
          }

          if (
            cue &&
            Number.isFinite(cue.startTime) &&
            Number.isFinite(cue.endTime) &&
            cue.endTime > cue.startTime &&
            typeof cue.text === "string"
          ) {
            const text = cleanCueText(cue.text);
            if (text) {
              let buffer = cueBuffers.get(meta.trackId);
              if (!buffer) {
                buffer = { meta, cues: [], timer: null };
                cueBuffers.set(meta.trackId, buffer);
              }
              buffer.cues.push({
                start: cue.startTime,
                end: cue.endTime,
                text
              });
              if (!buffer.timer) {
                buffer.timer = setTimeout(() => flushCueBuffer(meta.trackId), 50);
              }
            }
          }
        } catch (_) {
          // Ignore cue inspection error
        }
        return result;
      };
    }
  } catch (_) {
    // Ignore TextTrack hook errors
  }

  // --- Passive Element.prototype.attachShadow hook ---
  try {
    if (
      typeof Element !== "undefined" &&
      Element.prototype &&
      typeof Element.prototype.attachShadow === "function"
    ) {
      const origAttachShadow = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function sublensAttachShadow(init) {
        const shadowRoot = origAttachShadow.call(this, init);
        try {
          const mode = init && init.mode ? init.mode : "open";
          const tagName =
            this && this.tagName ? String(this.tagName).toLowerCase() : "";

          if (mode === "closed" && shadowRoot && typeof WeakRef !== "undefined") {
            closedShadowRoots.push(new WeakRef(shadowRoot));
            if (closedShadowRoots.length > 64) {
              for (let i = closedShadowRoots.length - 1; i >= 0; i--) {
                if (!closedShadowRoots[i].deref()) {
                  closedShadowRoots.splice(i, 1);
                }
              }
            }
          }

          queueMicrotask(() => {
            postBridgeMessage("SHADOW_ATTACHED", { mode, tagName });
          });
        } catch (_) {
          // Never mutate host synchronously or throw during custom element constructor
        }
        return shadowRoot;
      };
    }
  } catch (_) {
    // Ignore attachShadow hook errors
  }

  // --- Startup replay handshake ---
  try {
    window.addEventListener("message", (event) => {
      if (
        event.source !== window ||
        !event.data ||
        event.data.source !== ISOLATED_SOURCE ||
        event.data.type !== "BRIDGE_SYNC_REQUEST"
      ) {
        return;
      }

      for (const entry of recentTracks.values()) {
        postBridgeMessage(entry.type, entry.payload);
      }
    });
  } catch (_) {
    // Ignore listener error
  }
})(typeof window !== "undefined" ? window : globalThis);
