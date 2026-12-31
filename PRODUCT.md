# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Musicians and music students practicing with an instrument or composing at a desk (and occasionally on tablet/mobile). Their hands are often busy with an instrument, so they need glanceable real-time chord progression tracking synchronized to audio playback, fast loop controls over tricky passages, quick manual chord/key correction, and an approachable AI harmony tutor to explain why a progression works.

## Product Purpose

Music AI Tutor is a local AI-assisted harmony study workstation. Users upload an audio track, the backend analyzes it bar-by-bar (Demucs stem separation, structure/tempo, CQT+Viterbi/Chordino chords, Basic Pitch notes, librosa key), and the web client lets them listen, follow chords in time, loop sections or bar ranges, inspect or correct chord detections, and converse with a Gemini-powered harmony tutor grounded in the exact bar data.

Success means a musician can follow a song effortlessly without visual overload, loop and inspect any bar in one or two clicks, trust what the detector got right vs. what needs review, and read clear, structured harmonic explanations from the tutor.

## Positioning

Local, data-grounded harmonic tutoring: unlike generic chord-sheet sites or ungrounded chatbots, every bar carries detected bass notes, polyphonic note events, sub-bar chord changes, calibrated confidence, and user overrides—and the AI tutor answers strictly from that bar-level JSON without inventing notes.

## Operating Context

- Primary environment: desktop browser beside an instrument or DAW; responsive support required for tablet and mobile viewports.
- Core workflow: upload or load a saved song -> play/follow the active chord stream -> jump by section or select a bar range (click / Shift+click) to loop -> click a bar card to inspect details (notes, bass, sub-bar chords, candidates, edit chord) -> ask the AI tutor about the selected passage.
- Bilingual usage: Spanish (`es`) and English (`en`) UI localization with a user-accessible language switcher.

## Capabilities and Constraints

- **Decoupled REST API**: Frontend (`frontend/`, React 19 + TypeScript + Vite) communicates exclusively with the existing FastAPI `/api/v1` backend (`src/music_tutor/server.py`). No backend Python changes.
- **Audio streaming & looping**: Uses `/api/v1/songs/{song_id}/audio` with HTTP Range support; bar-accurate playback sync and range looping.
- **Data per bar**: `bar`, `start`, `end`, `local_bpm`, `section`, `selected_chord`, `user_chord`, `confidence`, `uncertain`, `chords` (sub-bar), `chord_candidates`, `bass_notes`, `detected_notes`.
- **Editable harmony**: Manual chord override per bar (`PATCH /api/v1/songs/{song_id}/bars/{bar_number}`) and manual key override (`PATCH /api/v1/songs/{song_id}/key`).
- **Frontend dependencies**: Lightweight libraries (e.g., Markdown rendering, icons) are permitted in `frontend/package.json`.
- **Localization**: Full UI localization for Spanish (`es`) and English (`en`).

## Evidence on Hand

- Working FastAPI backend and React frontend in this repository (`src/music_tutor/`, `frontend/`).
- Real analysis JSON fixtures in repo root (`salida.json`, `salida-v2.json`, `salida-SA.json`) reflecting real bar, chord, confidence, and note payloads.

## Product Principles

1. **Glanceable while playing**: Show fewer chord cards at a time with automatic synchronized scrolling so a musician's eyes stay locked on the current and upcoming bars instead of hunting through a dense wall of boxes.
2. **Progressive disclosure on bars**: Each bar card surfaces the primary chord and confidence at a glance; deeper musical detail (bass notes, detected notes, sub-bar chords, candidates, inline editing) reveals cleanly on click.
3. **Direct transport & looping**: Playback controls, scrub timeline, section jumps, and A–B bar looping must feel immediate and tactile, not buried behind a raw browser `<audio>` element.
4. **Conversational, legible tutoring**: AI harmony explanations render properly formatted Markdown (headings, lists, bold chord symbols, tables, code/progression blocks) with natural conversation motion and clear bar-range context.
5. **Honest uncertainty**: Uncertain detections and user overrides are visually distinct without creating visual noise.

## Accessibility & Inclusion

- Responsive layout across desktop, tablet, and mobile viewports.
- Keyboard-accessible controls, clear focus states, and legible contrast for musicians reading at arm's length.
- Respect `prefers-reduced-motion` for auto-scroll and conversational animations.
