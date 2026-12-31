---
version: 1
slug: "frontend-src-app-tsx"
primary_target: "frontend/src/App.tsx"
related_targets: ["frontend/src/index.css","frontend/src/components/TopBar.tsx","frontend/src/components/BarGrid.tsx","frontend/src/components/BarCard.tsx","frontend/src/components/AudioPlayerBar.tsx","frontend/src/components/TutorChat.tsx"]
---

# Surface Brief — Music AI Tutor Workstation

- **Scope**: `frontend/src/App.tsx` and all workstation UI components under `frontend/src/`
- **Mode**: Operate
- **Audience & Job**: Musicians and harmony students practicing with an instrument or composing at a desk (and tablet/mobile) who need glanceable real-time chord tracking, fast A–B bar looping, on-demand bar inspection/editing, and clear AI harmonic explanations in Spanish or English.
- **Constraints**: 100% decoupled React 19 + TypeScript + Vite client over existing `/api/v1` REST API; no Python backend changes; full ES/EN localization; responsive desktop + tablet + mobile; respect `prefers-reduced-motion`.
- **Critique reference comp**: `.impeccable/mocks/decision/acoustic-studio.jpg` (code-led build).

## Direction contract

THESIS: A warm acoustic-studio harmony workstation that replaces dense walls of chord boxes and raw browser audio controls with a focused, auto-scrolling 4-bar listening rail, progressive disclosure bar inspector, tactile transport dock, and Markdown-formatted AI tutor.

OWN-WORLD: Deep walnut-slate top navigation bar (`#1B1917`, ivory text `#F5F2EB`) anchoring a sunlit warm-stone workspace (`#F5F2EB`) with elevated warm-white cards (`#FFFDF9`), hairline warm borders (`#E4DDD0`), brass-amber active playhead and primary actions (`#C87D1A` / `#B4690E`), calm sage confidence bars (`#2F7D5B`), terracotta uncertain markers (`#C4552D`), and plum user-override indicators (`#6D4C9E`). Clean humanist sans UI paired with tabular monospace for bar indices, BPM, and timestamps.

STORY: The musician drops in or selects a song, immediately reads the 4–5 active bars at arm's length as the rail smoothly scrolls with playback, clicks any bar to inspect bass/notes/sub-chords/candidates or correct the chord, loops any passage or section in one tap, and reads structured harmonic explanations from the tutor.

FIRST VIEWPORT: Full-bleed desktop workstation split ~64/36 below the walnut-slate top bar (wordmark, song picker, Upload Audio, ES/EN switch, Gemini status). Left column stacks: compact song meta + key selector + section pills; focused horizontal auto-scrolling chord rail (showing ~4 cards cleanly with subtle follow-playback toggle, previous/next phrase controls, each card showing bar #, large chord symbol, confidence bar + %); inline progressive-disclosure bar detail drawer when a bar is clicked; and custom tactile audio transport dock (play/pause, timeline scrubber with section bands & A–B loop bracket, time readout, loop toggle, playback rate). Right column holds the sticky Tutor de Armonía panel with bar-range context badge, quick prompts, animated Markdown chat stream, typing indicator, and composer.

FORM: Acoustic Studio / Warm Walnut & Brass Rehearsal Room, candidate #4 of 7, seed key `f1068d49` (raised with monumental chord scale contrast, 4-bar phrase cadence, unmistakable state-edge badges, and fixed-width non-jumping card rail).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
