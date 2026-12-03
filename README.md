<div align="center">

<img src="icons/icon128.png" width="96" alt="SubLens Icon" />

# SubLens — Interactive Subtitle Dictionary

**Turn any video subtitle into an instant, click-or-hover dictionary & Anki vocabulary builder.**

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-6366f1?style=flat-square&logo=googlechrome&logoColor=white)](manifest.json)
[![Zero Build · Vanilla JS](https://img.shields.io/badge/Zero%20Build-Vanilla%20JS-f7df1e?style=flat-square&logo=javascript&logoColor=111111)](src/content/content.js)
[![Browsers: Chrome · Brave · Edge](https://img.shields.io/badge/Chrome%20%C2%B7%20Brave%20%C2%B7%20Edge-Compatible-22c55e?style=flat-square)](manifest.json)
[![UI: Spatial Liquid Glass](https://img.shields.io/badge/UI-Spatial%20Liquid%20Glass-38bdf8?style=flat-square)](src/content/tooltip-ui.js)
[![License: MIT](https://img.shields.io/badge/License-MIT-a855f7?style=flat-square)](LICENSE)

[Install in 3 Steps](#-install-load-unpacked) · [Architecture](#-architecture) · [Supported Players](#-supported-players--deep-dive) · [Local Testing](#local-testing--automated-verification) · [GitHub Repo](https://github.com/imgolamrabbani/SubLens)

</div>

---

**SubLens** is a zero-build-step Manifest V3 browser extension for language learners, movie buffs, and researchers who want to **learn vocabulary directly from movie, YouTube, Netflix, and streaming video subtitles** without leaving the player.

Click or hover any word in live video captions to reveal a **Shadow DOM Spatial Liquid Glass** dictionary card with definitions, IPA phonetics, audio pronunciation, synonyms, and one-click saving to a searchable deck with **Anki `.tsv` / `.csv` flashcard export**.

## ✨ Highlights

- **Click or Hover Subtitle Lookup**: Inspect any subtitle word instantaneously in **Click** mode or debounced (`250ms`) **Hover** mode—including Unicode diacritics and combining marks (`\p{M}`).
- **Smart Auto-Pause & Auto-Resume**: Automatically pauses the active `<video>` when you look up a word and resumes playback only if SubLens paused it when you dismiss the card.
- **Audio Pronunciation**: Plays native dictionary audio (preferring US audio when available) with automatic `window.speechSynthesis` fallback.
- **Universal 4-Layer Subtitle Detection**: Works across DOM caption engines, Shadow DOM players (open and `MAIN`-world tracked closed roots), HTML5 `<video>` `<track>` elements, obfuscated click-catcher overlays, and intercepted `.vtt` / `.srt` network streams.
- **Shadow DOM Spatial Liquid Glass UI**: Isolated `#sublens-tooltip-host` (`z-index: 2147483647`) with `backdrop-filter: blur(36px) saturate(210%)`, double-rim refraction, live `pointermove` specular tracking, and automatic `fullscreenElement` re-parenting.
- **Smart Dictionary + Local Caching**: Queries `api.dictionaryapi.dev` with local `chrome.storage.local` caching, English lemmatization fallbacks (`-ies`, `-es`, `-s`, `-ied`, `-ed`, `-ing`, doubled consonants), and Wiktionary REST API fallback.
- **Vocabulary Builder & Anki Export**: Search saved words by term, definition, or subtitle context line in the glassmorphic popup and export cleanly to **Anki `.tsv`** or UTF-8 **`.csv`**.

---

## 📦 Install (Load Unpacked)

No `npm install` or bundler required—load the folder straight into **Google Chrome**, **Brave**, or **Microsoft Edge**:

1. **Clone or download** this repository:
   ```bash
   git clone https://github.com/imgolamrabbani/SubLens.git
   ```
2. Open your browser's Extensions page (`chrome://extensions`, `brave://extensions`, or `edge://extensions`) and toggle **Developer mode** ON (top-right).
3. Click **Load unpacked** and select the cloned `SubLens` folder (`manifest.json` root).

> **Tip:** Pin **SubLens — Interactive Subtitle Dictionary** to your browser toolbar for one-click access to **Click / Hover** mode, **Auto-pause**, **Native `<video>` overlay**, and your saved **Vocabulary** list.

---

## 🧭 Architecture

SubLens splits responsibilities cleanly across four cooperating layers using Chrome's `MAIN` and `ISOLATED` content worlds plus a Manifest V3 background service worker:

```mermaid
flowchart LR
  PB["1. page-bridge.js<br/>(MAIN world · document_start)<br/>Intercepts fetch/XHR .vtt/.srt & attachShadow"] -->|"window.postMessage<br/>(sublens-page-bridge)"| SD["2. subtitle-detector.js<br/>(ISOLATED world · document_idle)<br/>DOM + Spatial Heuristic + TextTrack + Click-Catcher Piercing"]
  SD -->|"onWordInteract<br/>(word, context, rect)"| CT["content.js<br/>Orchestrator & Auto-Pause"]
  CT -->|"showLoading / showDefinition"| UI["3. tooltip-ui.js<br/>(Shadow DOM · Spatial Liquid Glass)<br/>Audio, Synonyms, Save Toggle, Fullscreen Re-parent"]
  CT -->|"chrome.runtime.sendMessage<br/>(LOOKUP_WORD / SAVE_WORD / GET_VOCAB)"| SW["4. service-worker.js<br/>(MV3 Background)<br/>Cache -> DictionaryAPI -> Lemmatizer -> Wiktionary"]
  POP["popup.html / popup.js<br/>Controls & Anki TSV/CSV Export"] -->|"chrome.runtime.sendMessage<br/>(GET_SETTINGS / UPDATE_SETTINGS / GET_VOCAB)"| SW
```

---

## 🔍 Supported Players & Deep Dive

<details>
<summary><strong>Supported Players &amp; Streaming Sites Matrix</strong></summary>

SubLens supports **15+ named player DOM engines** plus universal fallbacks for custom and obfuscated players:

| Category | Targets &amp; Selectors / Mechanism | Detection Mode |
| :--- | :--- | :--- |
| **Major Streaming Platforms** | YouTube (`.ytp-caption-segment`, `.captions-text`, `.caption-window`), Netflix (`.player-timedtext`, `.player-timedtext-text-container`), Crunchyroll (`.vilos-subtitles`, `.ASS-container`) | Mode A (DOM Observer) |
| **Media Servers &amp; Anime** | Plex (`[class*="Subtitles-"]`, `.libjass-subs`, `.ASS-box`), Jellyfin (`.videoSubtitles`, `.subtitles-container`, `.htmlVideoPlayer-subtitles`) | Mode A (DOM Observer) |
| **Open-Source Web Players** | Video.js (`.vjs-text-track-display`), JWPlayer (`.jw-captions`), ArtPlayer (`.art-subtitle`), DPlayer (`.dplayer-subtitle`), Plyr (`.plyr__captions`), Vidstack (`media-captions`, `.vds-captions`), Shaka (`.shaka-text-container`), FluidPlayer, Flowplayer, Clappr, Bitmovin, MediaElement, XGPlayer | Mode A (DOM Observer) |
| **HTML5 Native Video** | Any `<video>` with `<track>` / `TextTrack` cues rendered inside `#sublens-native-overlay` | Mode B (Native `TextTrack` Overlay) |
| **Custom / Obfuscated Embeds** | Randomized CSS classes over `<video>`, transparent click-catcher shields, or Shadow DOM players | Spatial Heuristic + Click-Catcher Piercing |
| **Network Subtitle Streams** | Dynamically fetched `.vtt` / WebVTT and `.srt` / SubRip tracks parsed in real time | Mode C (`MAIN`-world `page-bridge.js`) |

</details>

<details>
<summary><strong>How Universal Detection Works (4-Layer Pipeline)</strong></summary>

1. **DOM MutationObserver (Mode A)**: Watches known caption containers and generic `[class*="subtitle" i]` / `[class*="caption" i]` elements across the document and open/tracked Shadow DOMs, skipping UI controls and `#sublens-tooltip-host` / `#sublens-native-overlay`. Each word is wrapped in `<span class="sublens-word" data-word="...">` while preserving whitespace, punctuation, and combining marks.
2. **Spatial Heuristic Fallback**: When an embed uses hashed or obfuscated class names, SubLens evaluates text nodes overlaid near the bottom region of an active `<video>` using bounding-box overlap, text-shadow/backdrop readability, and filters out timestamps, watermarks, or player chrome.
3. **Click-Catcher Piercing (`isWordAtPoint`)**: Many streaming players place a transparent overlay `<div>` above captions to capture play/pause clicks. SubLens intercepts `pointerdown` / `click` / `mousemove` in the capture phase, walks `elementsFromPoint(x, y)` (and Shadow DOMs) past non-opaque blockers to find `.sublens-word`, and suppresses the player's toggle click so looking up a word never accidentally unpauses or seeks the video.
4. **`MAIN`-World VTT/SRT Bridge (`page-bridge.js`)**: Injected at `document_start` in `"world": "MAIN"`, it passively observes `fetch` and `XMLHttpRequest` responses for `.vtt` / `.srt` payloads (plus `Element.prototype.attachShadow` for closed shadow roots) and forwards parsed cues to `subtitle-detector.js` to render synchronized interactive captions.

</details>

<details>
<summary><strong>Controls, Gestures &amp; Spatial Liquid Glass UI</strong></summary>

- **Popup (`360px` wide)**:
  - **Header Status Pill**: Instant one-click Active / Paused toggle.
  - **Controls Tab**: Toggle **Enable SubLens**, **Auto-pause video**, **Lookup trigger** (`Click` vs `Hover`), and **Native `<video>` overlay**.
  - **Vocabulary Tab**: Live word count badge, instant filter across word/definition/subtitle context, individual card deletion, and export actions.
- **In-Page Tooltip (`#sublens-tooltip-host`)**:
  - Rendered inside an isolated Shadow DOM with frosted glass blur (`blur(36px) saturate(210%)`), subtle inner rim highlights, and cursor-reactive specular lighting.
  - Automatically positions above (or flips below) the word's `DOMRect` and clamps inside the viewport.
  - Supports clickable synonym pills for chain lookups, `Escape` or outside-click dismissal (consulting `SubtitleDetector.isWordAtPoint` so clicking the next subtitle word transitions smoothly), and fullscreen re-parenting.

</details>

<details>
<summary><strong>Anki Flashcard Export (.tsv / .csv)</strong></summary>

Open the **Vocabulary** tab in the SubLens popup to export your saved words:

- **Export TSV (Anki)**: Downloads `sublens-anki-YYYY-MM-DD.tsv` (tab-separated, headerless for direct **Anki → File → Import** card mapping with word, formatted meaning, subtitle context, phonetic, part of speech, definition, and source URL).
- **Export CSV**: Downloads `sublens-vocab-YYYY-MM-DD.csv` with a UTF-8 BOM (`\uFEFF`) and header row (`word,phonetic,partOfSpeech,definition,context,url,savedAt`) so IPA phonetics open cleanly in Excel, Numbers, and Google Sheets.

</details>

<details id="local-testing--automated-verification">
<summary><strong>Local Testing &amp; Automated Verification (<code>test/demo.html</code> &amp; <code>node test/verify.mjs</code>)</strong></summary>

1. **Interactive Browser Sandbox (`test/demo.html`)**:
   - Open `test/demo.html` in Chrome/Brave/Edge (enable **Allow access to file URLs** on `chrome://extensions` if opening via `file://`, or run `python3 -m http.server 8080` and visit `http://localhost:8080/test/demo.html`).
   - Test DOM captions, HTML5 `<video>` + `<track>` WebVTT cues, an obfuscated click-catcher embed, and a Shadow DOM player with sample dialogue words like *ephemeral*, *serendipity*, *ubiquitous*, *melancholy*, and *clandestine*.
2. **Automated Verification Suite (`test/verify.mjs`)**:
   ```bash
   node test/verify.mjs
   ```
   Runs 15 automated checks covering `node --check` across all 7 extension JS files, MV3 `manifest.json` & icon validation, `popup.html` CSP compliance, cross-file message/bridge contracts, `normalizeWord`, `getLemmaCandidates`, `tokenizeText`, `parseSubtitles` (VTT & SRT), spatial heuristic scoring, dictionary/Wiktionary parsing, and mocked end-to-end `handleMessage` / `lookupWord` execution.

</details>

<details>
<summary><strong>FAQ</strong></summary>

- **Why doesn't SubLens inject into another extension's internal player page (e.g., `chrome-extension://...`)?**  
  Chrome's security model isolates `chrome-extension://` origins: content scripts declared with `<all_urls>` are never allowed to inject into pages belonging to another extension. For example, if you watch videos inside the **FastStream** extension player (`chrome-extension://...`), a standalone unpacked extension cannot attach to that page directly—SubLens must be bundled inside FastStream's own player integration (as in `FastStream-SubLens`) to run there.
- **Why didn't it work on a local `file://` video or `test/demo.html`?**  
  In `chrome://extensions` → **SubLens** → **Details**, enable **Allow access to file URLs**, then reload the page.
- **Does SubLens require any API keys or external build tools?**  
  No. SubLens uses zero-config public endpoints (`api.dictionaryapi.dev` and `en.wiktionary.org`) and ships as pure vanilla HTML, CSS, and JavaScript.

</details>

---

## 📁 Project Structure

```text
SubLens/
├── manifest.json                 # Manifest V3 config (MAIN + ISOLATED content scripts & SW)
├── LICENSE                       # MIT License
├── README.md
├── icons/
│   ├── icon16.png
│   ├── icon48.png
│   └── icon128.png
├── src/
│   ├── background/
│   │   └── service-worker.js     # DictionaryAPI + lemmatizer + Wiktionary fallback & cache
│   ├── content/
│   │   ├── page-bridge.js        # MAIN-world .vtt/.srt & closed Shadow DOM observer
│   │   ├── subtitle-detector.js  # DOM, Spatial, TextTrack & Click-Catcher engine
│   │   ├── tooltip-ui.js         # Shadow DOM Spatial Liquid Glass definition card
│   │   └── content.js            # Content coordinator, auto-pause & save wiring
│   ├── popup/
│   │   ├── popup.html            # MV3 CSP-compliant extension popup
│   │   ├── popup.css             # Spatial Liquid Glass dark-mode styles
│   │   └── popup.js              # Settings controls, search, and Anki TSV/CSV export
│   └── shared/
│       └── storage.js            # Shared normalization & chrome.storage helpers
└── test/
    ├── demo.html                 # Local multi-player test sandbox
    └── verify.mjs                # 15-check Node verification suite
```

---

## 📄 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for full text.
