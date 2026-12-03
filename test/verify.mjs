import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}`);
    console.error(`      ${err && err.stack ? err.stack : err}`);
  }
}

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), "utf8");
}

function readPngDimensions(relPath) {
  const buf = fs.readFileSync(path.join(ROOT, relPath));
  const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.length >= 24, `${relPath} is too small to be a PNG`);
  assert.ok(buf.subarray(0, 8).equals(PNG_SIG), `${relPath} missing PNG signature`);
  assert.equal(buf.subarray(12, 16).toString("ascii"), "IHDR", `${relPath} missing IHDR chunk`);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

// 1. JS Syntax Checks (all 7 JS files including page-bridge.js)
await test("node --check passes on all 7 extension JS files", () => {
  const jsFiles = [
    "src/background/service-worker.js",
    "src/shared/storage.js",
    "src/content/page-bridge.js",
    "src/content/tooltip-ui.js",
    "src/content/subtitle-detector.js",
    "src/content/content.js",
    "src/popup/popup.js",
  ];
  for (const rel of jsFiles) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `Missing JS file: ${rel}`);
    execFileSync(process.execPath, ["--check", abs], { stdio: "pipe" });
  }
});

// 2. Manifest V3 & Universal Frame Coverage Checks
await test("manifest.json is valid MV3 with MAIN/ISOLATED content scripts and valid icons", () => {
  const manifestRaw = readText("manifest.json");
  const manifest = JSON.parse(manifestRaw);

  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, "SubLens — Interactive Subtitle Dictionary");
  assert.equal(manifest.version, "1.0.0");
  assert.ok(Array.isArray(manifest.permissions) && manifest.permissions.includes("storage"));
  assert.ok(
    Array.isArray(manifest.host_permissions) &&
      manifest.host_permissions.includes("https://api.dictionaryapi.dev/*") &&
      manifest.host_permissions.includes("https://en.wiktionary.org/*")
  );

  assert.ok(Array.isArray(manifest.content_scripts) && manifest.content_scripts.length === 2);

  const mainEntry = manifest.content_scripts.find((cs) => cs.world === "MAIN");
  assert.ok(mainEntry, "Missing world: MAIN content_scripts entry");
  assert.deepEqual(mainEntry.matches, ["<all_urls>"]);
  assert.equal(mainEntry.all_frames, true);
  assert.equal(mainEntry.match_about_blank, true);
  assert.equal(mainEntry.match_origin_as_fallback, true);
  assert.equal(mainEntry.run_at, "document_start");
  assert.deepEqual(mainEntry.js, ["src/content/page-bridge.js"]);

  const isolatedEntry = manifest.content_scripts.find((cs) => cs.world !== "MAIN");
  assert.ok(isolatedEntry, "Missing ISOLATED content_scripts entry");
  assert.deepEqual(isolatedEntry.matches, ["<all_urls>"]);
  assert.equal(isolatedEntry.all_frames, true);
  assert.equal(isolatedEntry.match_about_blank, true);
  assert.equal(isolatedEntry.match_origin_as_fallback, true);
  assert.equal(isolatedEntry.run_at, "document_idle");
  assert.deepEqual(isolatedEntry.js, [
    "src/shared/storage.js",
    "src/content/tooltip-ui.js",
    "src/content/subtitle-detector.js",
    "src/content/content.js",
  ]);

  const referenced = new Set();
  if (manifest.background?.service_worker) referenced.add(manifest.background.service_worker);
  if (manifest.action?.default_popup) referenced.add(manifest.action.default_popup);
  for (const p of Object.values(manifest.action?.default_icon || {})) referenced.add(p);
  for (const p of Object.values(manifest.icons || {})) referenced.add(p);
  for (const cs of manifest.content_scripts || []) {
    for (const js of cs.js || []) referenced.add(js);
    for (const css of cs.css || []) referenced.add(css);
  }

  for (const rel of referenced) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `Referenced file missing: ${rel}`);
  }

  assert.deepEqual(readPngDimensions("icons/icon16.png"), { width: 16, height: 16 });
  assert.deepEqual(readPngDimensions("icons/icon48.png"), { width: 48, height: 48 });
  assert.deepEqual(readPngDimensions("icons/icon128.png"), { width: 128, height: 128 });
});

// 3. No temporary icon generator scripts left behind
await test("no temporary icon generator scripts remain in workspace", () => {
  const entries = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        entries.push(path.relative(ROOT, full));
      }
    }
  }
  walk(ROOT);
  const bad = entries.filter((p) => /\.(py|sh)$/i.test(p) || /gen.*icon|make.*icon|tmp/i.test(p));
  assert.deepEqual(bad, [], `Unexpected temporary/script files found: ${bad.join(", ")}`);
});

// 4. Popup CSP & Asset Checks
await test("src/popup/popup.html is MV3 CSP compliant (no inline scripts or on* handlers)", () => {
  const html = readText("src/popup/popup.html");
  const scriptMatches = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.ok(scriptMatches.length > 0, "Expected external <script src='popup.js'> in popup.html");
  for (const [, attrs, body] of scriptMatches) {
    assert.match(attrs, /\bsrc\s*=\s*["'][^"']+["']/i, "Inline <script> without src violates MV3 CSP");
    assert.equal(body.trim(), "", "Script tag with src should not contain inline JS body");
  }

  assert.equal(/\bon[a-z]+\s*=/i.test(html), false, "Inline on*= handler violates MV3 CSP");
  assert.equal(/javascript:/i.test(html), false, "javascript: URL violates MV3 CSP");

  assert.ok(fs.existsSync(path.join(ROOT, "src/popup/popup.css")));
  assert.ok(fs.existsSync(path.join(ROOT, "src/popup/popup.js")));

  const popupJs = readText("src/popup/popup.js");
  const idMatches = [...popupJs.matchAll(/getElementById\(\s*["']([^"']+)["']\s*\)/g)];
  assert.ok(idMatches.length > 0, "Expected getElementById calls in popup.js");
  for (const [, id] of idMatches) {
    assert.ok(
      new RegExp(`\\bid\\s*=\\s*["']${id}["']`).test(html),
      `popup.html missing DOM element id="${id}" required by popup.js`
    );
  }
});

// 5. Cross-file Contract Consistency
await test("cross-file message types, bridge contracts, isWordAtPoint, and settings keys match", () => {
  const storageSrc = readText("src/shared/storage.js");
  const swSrc = readText("src/background/service-worker.js");
  const bridgeSrc = readText("src/content/page-bridge.js");
  const tooltipSrc = readText("src/content/tooltip-ui.js");
  const detectorSrc = readText("src/content/subtitle-detector.js");
  const contentSrc = readText("src/content/content.js");
  const popupSrc = readText("src/popup/popup.js");

  for (const msgType of ["LOOKUP_WORD", "SAVE_WORD", "REMOVE_WORD", "GET_VOCAB", "GET_SETTINGS", "UPDATE_SETTINGS"]) {
    assert.ok(swSrc.includes(`"${msgType}"`), `service-worker.js missing message type ${msgType}`);
  }
  for (const msgType of ["LOOKUP_WORD", "SAVE_WORD", "REMOVE_WORD", "GET_VOCAB", "GET_SETTINGS"]) {
    assert.ok(contentSrc.includes(`"${msgType}"`), `content.js missing message type ${msgType}`);
  }
  for (const msgType of ["GET_SETTINGS", "UPDATE_SETTINGS", "GET_VOCAB", "REMOVE_WORD"]) {
    assert.ok(popupSrc.includes(`"${msgType}"`), `popup.js missing message type ${msgType}`);
  }

  for (const key of ["enabled", "autoPause", "triggerMode", "overlayMode"]) {
    assert.ok(storageSrc.includes(key), `storage.js missing setting ${key}`);
    assert.ok(swSrc.includes(key), `service-worker.js missing setting ${key}`);
    assert.ok(detectorSrc.includes(key), `subtitle-detector.js missing setting ${key}`);
    assert.ok(contentSrc.includes(key), `content.js missing setting ${key}`);
    assert.ok(popupSrc.includes(key), `popup.js missing setting ${key}`);
  }

  for (const fn of ["showLoading", "showDefinition", "showError", "hide", "isVisible", "onClose", "onSaveToggle"]) {
    assert.ok(tooltipSrc.includes(fn), `tooltip-ui.js missing API ${fn}`);
  }
  for (const fn of ["start", "stop", "updateOptions", "pauseActiveVideo", "resumeActiveVideo", "isWordAtPoint"]) {
    assert.ok(detectorSrc.includes(fn), `subtitle-detector.js missing API ${fn}`);
  }

  // Hit-testing & fullscreen mount contract between tooltip-ui.js and subtitle-detector.js
  assert.ok(tooltipSrc.includes("isWordAtPoint"), "tooltip-ui.js must consult SubtitleDetector.isWordAtPoint");
  assert.ok(
    tooltipSrc.includes("shadowRoot.fullscreenElement") && tooltipSrc.includes('"VIDEO"') && tooltipSrc.includes('"IFRAME"'),
    "tooltip-ui.js must drill shadowRoot.fullscreenElement and avoid mounting inside VIDEO/IFRAME"
  );

  // Page-bridge <-> SubtitleDetector contract
  for (const token of [
    "sublens-page-bridge",
    "sublens-isolated",
    "BRIDGE_SYNC_REQUEST",
    "SUBTITLE_TRACK",
    "TEXT_TRACK_CUES",
    "SHADOW_ATTACHED",
  ]) {
    assert.ok(bridgeSrc.includes(token), `page-bridge.js missing bridge token ${token}`);
    assert.ok(detectorSrc.includes(token), `subtitle-detector.js missing bridge token ${token}`);
  }
});

// 6. Demo page check
await test("test/demo.html contains DOM subtitles, <video> + <track>, obfuscated click-catcher, and Shadow DOM player", () => {
  const demo = readText("test/demo.html");
  assert.ok(demo.includes("ytp-caption-segment"));
  assert.ok(/class="[^"]*subtitle[^"]*"/i.test(demo));
  assert.ok(demo.includes("<video"));
  assert.ok(demo.includes("text/vtt") && demo.includes("track"));
  assert.ok(demo.includes("x9k2-overlay") && demo.includes("x9k2-catcher"));
  assert.ok(demo.includes("sublens-shadow-player") && demo.includes("attachShadow"));
  for (const word of ["ephemeral", "serendipity", "ubiquitous", "melancholy", "clandestine"]) {
    assert.ok(demo.toLowerCase().includes(word), `demo.html missing sample word: ${word}`);
  }
});

// 7. Unit Tests: Storage, ServiceWorker, PageBridge, SubtitleDetector
const Storage = require("../src/shared/storage.js");
const ServiceWorker = require("../src/background/service-worker.js");
const PageBridge = require("../src/content/page-bridge.js");
const SubtitleDetector = require("../src/content/subtitle-detector.js");

await test("normalizeWord strips punctuation/quotes and preserves internal apostrophes, hyphens, and \\p{M} marks", () => {
  assert.equal(Storage.normalizeWord("  “Ephemeral,” "), "ephemeral");
  assert.equal(Storage.normalizeWord("...Serendipity?!"), "serendipity");
  assert.equal(Storage.normalizeWord("don’t"), "don't");
  assert.equal(Storage.normalizeWord("O'Connor's"), "o'connor's");
  assert.equal(Storage.normalizeWord("well-known!"), "well-known");
  assert.equal(Storage.normalizeWord("Naïve."), "naïve");
  assert.equal(Storage.normalizeWord("“cafe\u0301!”"), "cafe\u0301");
  assert.equal(Storage.normalizeWord("«مَرْحَبًا!»"), "مَرْحَبًا");
  assert.equal(Storage.normalizeWord("---"), "");
  assert.equal(Storage.normalizeWord(null), "");
  assert.equal(ServiceWorker.normalizeWord("“Ubiquitous”"), "ubiquitous");
  assert.equal(ServiceWorker.normalizeWord("(e\u0301lan)"), "e\u0301lan");
});

await test("getLemmaCandidates generates accurate English lemma candidates", () => {
  assert.ok(ServiceWorker.getLemmaCandidates("mysteries").includes("mystery"));
  assert.ok(ServiceWorker.getLemmaCandidates("watches").includes("watch"));
  assert.ok(ServiceWorker.getLemmaCandidates("ephemerals").includes("ephemeral"));
  assert.ok(ServiceWorker.getLemmaCandidates("stopped").includes("stop"));
  assert.ok(ServiceWorker.getLemmaCandidates("danced").includes("dance"));
  assert.ok(ServiceWorker.getLemmaCandidates("studied").includes("study"));
  assert.ok(ServiceWorker.getLemmaCandidates("running").includes("run"));
  assert.ok(ServiceWorker.getLemmaCandidates("making").includes("make"));
  assert.ok(ServiceWorker.getLemmaCandidates("happily").includes("happy"));
  assert.ok(ServiceWorker.getLemmaCandidates("hero's").includes("hero"));
  assert.deepEqual(ServiceWorker.getLemmaCandidates("hi"), []);
});

await test("tokenizeText splits words cleanly, preserves combining marks, and reconstructs exact input text", () => {
  const line = "She stopped—she didn’t expect \"ephemeral\" cafe\u0301 مَرْحَبًا!";
  const tokens = SubtitleDetector.tokenizeText(line);
  assert.equal(tokens.map((t) => t.text).join(""), line);

  const words = tokens.filter((t) => t.type === "word").map((t) => t.word);
  assert.deepEqual(words, ["she", "stopped", "she", "didn't", "expect", "ephemeral", "cafe\u0301", "مَرْحَبًا"]);

  assert.deepEqual(SubtitleDetector.tokenizeText(""), []);
});

await test("parseSubtitles parses WebVTT with metadata, <c>/timestamps, entity decoding, and cue sorting", () => {
  const vtt = [
    "\uFEFFWEBVTT - Demo Track",
    "",
    "NOTE This comment block should be skipped",
    "",
    "STYLE",
    "::cue { color: white; }",
    "",
    "00:10.500 --> 00:14.000 align:middle line:85%",
    "<v Speaker2>Second &amp; <i>later</i> cue&#39;s line.</v>",
    "",
    "cue-1",
    "00:00:01.250 --> 00:00:04.500",
    "<c.cyan>Ephemeral</c> <00:00:02.000><c>moments</c><br/>linger&nbsp;on&#x21;",
    "",
    "00:05.000 --> 00:04.000",
    "Invalid reversed timing should be ignored",
  ].join("\n");

  const cues = PageBridge.parseSubtitles(vtt);
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0], {
    start: 1.25,
    end: 4.5,
    text: "Ephemeral moments\nlinger on!",
  });
  assert.deepEqual(cues[1], {
    start: 10.5,
    end: 14,
    text: "Second & later cue's line.",
  });
});

await test("parseSubtitles parses SRT with comma timings, CRLF, and out-of-order sorting", () => {
  const srt = [
    "2",
    "00:01:02,000 --> 00:01:05,500",
    "<b>Clandestine</b> &lt;signal&gt;.",
    "",
    "1",
    "00:00:03,100 --> 00:00:06,200",
    "Pure &quot;serendipity&quot;.",
    "",
    "3",
    "00:00:07,000 --> 00:00:09,000",
    "   ",
  ].join("\r\n");

  const cues = PageBridge.parseSubtitles(srt, "srt");
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0], {
    start: 3.1,
    end: 6.2,
    text: 'Pure "serendipity".',
  });
  assert.deepEqual(cues[1], {
    start: 62,
    end: 65.5,
    text: "Clandestine <signal>.",
  });
  assert.deepEqual(PageBridge.parseSubtitles("not a subtitle file"), []);
});

await test("spatial heuristic rejects timestamps/controls and scores real bottom cues properly", () => {
  const { isLikelyControlOrTimestamp, scoreSpatialCandidate } = SubtitleDetector;

  // Should reject timestamps, telemetry, non-letters, long blocks, and control attributes
  assert.equal(isLikelyControlOrTimestamp("35:57 / 1:53:34", "x9k2-time"), true);
  assert.equal(isLikelyControlOrTimestamp("01:23:45", "timer"), true);
  assert.equal(isLikelyControlOrTimestamp("1.5x", "speed"), true);
  assert.equal(isLikelyControlOrTimestamp("1080p", "quality"), true);
  assert.equal(isLikelyControlOrTimestamp("--- • ---", "sep"), true);
  assert.equal(isLikelyControlOrTimestamp("Play Pause", "vjs-control-bar"), true);
  assert.equal(isLikelyControlOrTimestamp("Live Watermark", "player-watermark-badge"), true);
  assert.equal(isLikelyControlOrTimestamp(new Array(50).fill("word").join(" "), "x9k2-overlay"), true);

  // Should accept real subtitle text (including obfuscated classes or classes with 'subtitle')
  assert.equal(isLikelyControlOrTimestamp("Amidst the cacophony, an intrepid traveler paused.", "x9k2-cue-line"), false);
  assert.equal(isLikelyControlOrTimestamp("Control your destiny.", "subtitle-control-line"), false);

  const vRect = { left: 0, top: 0, right: 1280, bottom: 720, width: 1280, height: 720 };
  const goodScore = scoreSpatialCandidate({
    elRect: { left: 240, top: 580, right: 1040, bottom: 630, width: 800, height: 50 },
    vRect,
    textAlign: "center",
    bgAlpha: 0.8,
    fontSize: 24,
    isDynamic: true,
  });
  assert.ok(goodScore >= 4, `Expected spatial score >= 4 for bottom centered cue, got ${goodScore}`);

  const midScore = scoreSpatialCandidate({
    elRect: { left: 240, top: 240, right: 1040, bottom: 290, width: 800, height: 50 },
    vRect,
    textAlign: "center",
    bgAlpha: 0.8,
    fontSize: 24,
    matchedSelector: false,
  });
  assert.ok(midScore < 4, `Expected middle-35% non-selector text to be rejected, got ${midScore}`);
});

await test("parseDictionaryApiResponse parses phonetics, US audio preference, meanings, and synonyms", () => {
  const samplePayload = [
    {
      word: "ephemeral",
      phonetic: "/ɪˈfɛm.ə.ɹəl/",
      phonetics: [
        { text: "/ɪˈfɛm.ə.ɹəl/", audio: "//ssl.gstatic.com/dictionary/static/sounds/20200429/ephemeral--_gb_1.mp3" },
        { text: "/ɪˈfɛm.ə.ɹəl/", audio: "https://api.dictionaryapi.dev/media/pronunciations/en/ephemeral-us.mp3" },
      ],
      meanings: [
        {
          partOfSpeech: "adjective",
          synonyms: ["fleeting", "transient"],
          definitions: [
            {
              definition: "Lasting for a very short time.",
              example: "Fashions are ephemeral.",
              synonyms: ["short-lived", "fleeting"],
            },
            {
              definition: "Lasting for a very short time.",
            },
          ],
        },
      ],
    },
  ];

  const parsed = ServiceWorker.parseDictionaryApiResponse(samplePayload, "ephemeral");
  assert.ok(parsed);
  assert.equal(parsed.word, "ephemeral");
  assert.equal(parsed.phonetic, "/ɪˈfɛm.ə.ɹəl/");
  assert.equal(parsed.audioUrl, "https://api.dictionaryapi.dev/media/pronunciations/en/ephemeral-us.mp3");
  assert.equal(parsed.meanings.length, 1);
  assert.equal(parsed.meanings[0].partOfSpeech, "adjective");
  assert.equal(parsed.meanings[0].example, "Fashions are ephemeral.");
  assert.deepEqual(parsed.meanings[0].synonyms, ["short-lived", "fleeting", "transient"]);

  assert.equal(ServiceWorker.parseDictionaryApiResponse([]), null);
  assert.equal(ServiceWorker.parseDictionaryApiResponse(null), null);
});

await test("parseWiktionaryResponse strips HTML tags/entities and handles English sections", () => {
  const wiktPayload = {
    en: [
      {
        partOfSpeech: "Noun",
        definitions: [
          {
            definition:
              "A <a href='/wiki/unsought'>lucky</a> &amp; <i>unexpected</i> discovery&#39;s joy.&nbsp;",
            examples: ["Finding that café was pure <b>serendipity</b>."],
          },
        ],
      },
    ],
  };

  const parsed = ServiceWorker.parseWiktionaryResponse(wiktPayload, "Serendipity");
  assert.ok(parsed);
  assert.equal(parsed.word, "serendipity");
  assert.equal(parsed.meanings.length, 1);
  assert.equal(parsed.meanings[0].partOfSpeech, "noun");
  assert.equal(parsed.meanings[0].definition, "A lucky & unexpected discovery's joy.");
  assert.equal(parsed.meanings[0].example, "Finding that café was pure serendipity.");
  assert.equal(ServiceWorker.parseWiktionaryResponse({ fr: [] }, "bonjour"), null);
});

await test("service-worker handleMessage & lookupWord work end-to-end with mocked chrome.storage & fetch", async () => {
  const store = {};
  globalThis.chrome = {
    runtime: {},
    storage: {
      local: {
        get(key, cb) {
          if (typeof key === "string") {
            cb({ [key]: store[key] });
          } else {
            cb(Object.assign({}, store));
          }
        },
        set(items, cb) {
          Object.assign(store, items);
          cb();
        },
      },
    },
  };

  const fetchCalls = [];
  globalThis.fetch = async (url) => {
    fetchCalls.push(url);
    if (url.endsWith("/running")) {
      return { ok: false, status: 404 };
    }
    if (url.endsWith("/run")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return [
            {
              word: "run",
              phonetic: "/ɹʌn/",
              phonetics: [],
              meanings: [
                {
                  partOfSpeech: "verb",
                  definitions: [{ definition: "To move swiftly on foot." }],
                },
              ],
            },
          ];
        },
      };
    }
    if (url.includes("dictionaryapi.dev") && url.endsWith("/clandestine")) {
      return { ok: false, status: 404 };
    }
    if (url.includes("en.wiktionary.org") && url.endsWith("/clandestine")) {
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            en: [
              {
                partOfSpeech: "Adjective",
                definitions: [{ definition: "Done or kept in <i>secret</i>." }],
              },
            ],
          };
        },
      };
    }
    return { ok: false, status: 404 };
  };

  const s1 = await ServiceWorker.handleMessage({ type: "GET_SETTINGS" });
  assert.equal(s1.ok, true);
  assert.deepEqual(s1.settings, { enabled: true, autoPause: true, triggerMode: "click", overlayMode: true });

  const s2 = await ServiceWorker.handleMessage({
    type: "UPDATE_SETTINGS",
    settings: { triggerMode: "hover", autoPause: false },
  });
  assert.equal(s2.ok, true);
  assert.deepEqual(s2.settings, { enabled: true, autoPause: false, triggerMode: "hover", overlayMode: true });

  const saveRes = await ServiceWorker.handleMessage({
    type: "SAVE_WORD",
    entry: {
      word: "Ephemeral",
      phonetic: "/ɪˈfɛm.ə.ɹəl/",
      partOfSpeech: "adjective",
      definition: "Lasting for a very short time.",
      context: "The beauty of these ephemeral moments.",
      url: "https://example.com",
    },
  });
  assert.equal(saveRes.ok, true);

  const vocab1 = await ServiceWorker.handleMessage({ type: "GET_VOCAB" });
  assert.equal(vocab1.ok, true);
  assert.equal(vocab1.vocab.length, 1);
  assert.equal(vocab1.vocab[0].word, "ephemeral");

  const rmRes = await ServiceWorker.handleMessage({ type: "REMOVE_WORD", word: "ephemeral" });
  assert.equal(rmRes.ok, true);
  const vocab2 = await ServiceWorker.handleMessage({ type: "GET_VOCAB" });
  assert.equal(vocab2.vocab.length, 0);

  const l1 = await ServiceWorker.handleMessage({ type: "LOOKUP_WORD", word: "Running!" });
  assert.equal(l1.ok, true);
  assert.equal(l1.data.word, "run");

  const callsBeforeCacheHit = fetchCalls.length;
  const l1Cached = await ServiceWorker.handleMessage({ type: "LOOKUP_WORD", word: "running" });
  assert.equal(l1Cached.ok, true);
  assert.equal(fetchCalls.length, callsBeforeCacheHit);

  const l2 = await ServiceWorker.handleMessage({ type: "LOOKUP_WORD", word: "clandestine" });
  assert.equal(l2.ok, true);
  assert.equal(l2.data.meanings[0].definition, "Done or kept in secret.");

  delete globalThis.chrome;
  delete globalThis.fetch;
});

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
