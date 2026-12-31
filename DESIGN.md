---
name: Music AI Tutor
description: Warm acoustic-studio harmony study workstation with synchronized chord rail, progressive-disclosure bar inspector, and Markdown AI tutoring.
colors:
  brass: "#c87d1a"
  brass-hover: "#b06c13"
  brass-ink: "#7a4809"
  brass-soft: "#fdf4e5"
  sage: "#2f7d5b"
  terracotta: "#c4552d"
  terracotta-soft: "#fcece6"
  plum: "#6d4c9e"
  plum-soft: "#f2ecf9"
  walnut-shell: "#1b1917"
  walnut-elevated: "#292522"
  walnut-border: "#3c3631"
  stone-canvas: "#f5f2eb"
  warm-surface: "#fffdf9"
  surface-subtle: "#f7f3ea"
  hairline: "#e4ddd0"
  border-strong: "#d3c9b8"
  ink-primary: "#1c1917"
  ink-secondary: "#575049"
  ink-muted: "#787066"
typography:
  chord-display:
    fontFamily: "Figtree, system-ui, -apple-system, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 800
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Figtree, system-ui, -apple-system, sans-serif"
    fontSize: "1.35rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Figtree, system-ui, -apple-system, sans-serif"
    fontSize: "1.05rem"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Figtree, system-ui, -apple-system, sans-serif"
    fontSize: "0.9rem"
    fontWeight: 400
    lineHeight: 1.55
  tabular:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, monospace"
    fontSize: "0.8rem"
    fontWeight: 600
    lineHeight: 1.3
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  pill: "999px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.brass}"
    textColor: "{colors.warm-surface}"
    rounded: "{rounded.sm}"
    padding: "10px 18px"
  button-primary-hover:
    backgroundColor: "{colors.brass-hover}"
  bar-card:
    backgroundColor: "{colors.warm-surface}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.lg}"
    padding: "14px 16px 15px"
  tutor-panel:
    backgroundColor: "{colors.warm-surface}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.lg}"
---

# Design System: Music AI Tutor

## Overview

**Creative North Star: "Warm Acoustic Studio Desk"**

Music AI Tutor trades the dark neon DAW cliché and the cold gray CRUD dashboard for a sunlit rehearsal desk. A deep walnut-slate navigation shell anchors a warm stone workspace where elevated ivory cards hold only what a musician needs at arm's length: a focused 4-bar auto-scrolling chord rail, an on-demand bar inspector, a tactile transport dock, and a readable Markdown AI tutor.

Color does operational work rather than decoration: brass amber signals live playback and primary actions, calm sage measures harmonic confidence, terracotta flags uncertain detections, and plum marks user-corrected chords.

**Key Characteristics:**
- High-contrast warm daylight canvas designed for reading beside an instrument without glare.
- Strict progressive disclosure: bar cards display only bar number, primary chord symbol, and confidence; full note/sub-bar/candidate details open on click.
- Tabular monospace strictly reserved for musical measurements (bar indices, BPM, timestamps, confidence percentages) and chord code pills.
- Full Spanish (`es`) and English (`en`) UI parity with `prefers-reduced-motion` compliance.

## Colors

Warm stone neutrals and a deep walnut header let four semantic studio accents carry state unambiguously.

### Primary
- **Studio Brass** (`brass`): Active playing bar highlight, transport play/pause button, active loop bracket, active section pill, and primary call-to-action controls.

### Secondary
- **Confidence Sage** (`sage`): High-to-medium chord detection confidence fills and healthy backend status dot.

### Tertiary
- **Uncertain Terracotta** (`terracotta`): Low-confidence chord fills (`< 58%`), uncertain badges, and error banners.
- **Override Plum** (`plum`): User-edited chord borders, badges, and confidence overrides.

### Neutral
- **Walnut Shell** (`walnut-shell`, `walnut-elevated`, `walnut-border`): Sticky top application bar and dark dropdown surfaces.
- **Sunlit Stone & Ivory** (`stone-canvas`, `warm-surface`, `surface-subtle`): Workspace ground, elevated cards, and inset wells.
- **Charcoal Ink** (`ink-primary`, `ink-secondary`, `ink-muted`): Primary copy, secondary labels, and metadata.

### Named Rules
**The Operational Color Rule.** Brass signals live position and primary action; sage, terracotta, and plum carry detection state. Never use accent colors decoratively on static chrome.

## Typography

**Display & UI Font:** Figtree (with system-ui fallback)
**Tabular / Measurement Font:** JetBrains Mono (with ui-monospace fallback)

**Character:** Friendly, open-aperture humanist sans paired with crisp tabular numerals so chord symbols stay legible from arm's length while timestamps and BPM never jitter during playback.

### Hierarchy
- **Chord Display** (800, 1.75rem, 1.1): Primary chord symbol centered inside each bar card.
- **Headline** (700, 1.35rem, 1.25): Inspected bar chord heading and empty-state title.
- **Title** (700, 1.05rem, 1.3): Brand wordmark, song filename, and Tutor panel heading.
- **Body** (400, 0.9rem, 1.55): Tutor Markdown explanations, settings descriptions, and controls.
- **Tabular** (600, 0.8rem, 1.3): Bar indices (`#7`), timestamps (`0:42 / 3:18`), BPM, and confidence percentages.

## Layout

Two-column desktop workstation (`1.75fr / 1fr`, max-width `1640px`, `20px` gap) below a sticky top bar. The left studio column stacks song metadata + section pills, the horizontal 4-card auto-scrolling chord rail (`scroll-snap-type: x proximity`), the conditional bar detail drawer, and the custom transport dock. The right column holds the sticky Tutor chat panel (`calc(100vh - 100px)`).

Responsive breakpoints collapse to a single column below `1100px` (3 cards visible on the rail) and tighten top bar controls and 2-card rail framing below `720px`.

## Elevation & Depth

Surfaces rely on hairline warm borders paired with whisper-soft offset shadows (`--shadow-card`). Active playing bars lift subtly with a warm brass-tinted shadow (`--shadow-active`), and the Settings popover uses deeper elevation (`--shadow-popover`).

## Shapes

Generous card corners (`16px`), crisp control corners (`8px–12px`), and pill radii (`999px`) for section jumps, loop toggles, and status chips. The active playing bar card uses a 4px top brass border with a centered top playhead pointer notch.

## Components

### Buttons
- **Shape:** Rounded rectangle (`8px`) for toolbar actions, circular (`50%`) for primary Play/Pause, pill (`999px`) for loop and section toggles.
- **Primary:** Brass fill with warm-white text, darkening on hover and compressing subtly on active press.

### Chord Rail Cards
- **Shape:** `16px` radius, fixed quarter-width flex basis on desktop (`calc((100% - 36px) / 4)`).
- **Content:** Strictly bar number, optional status pill, centered monumental chord symbol, and scaleX-animated confidence bar with percentage.

### Audio Transport Dock
- **Controls:** Prev/Next bar, Play/Pause, interactive scrub timeline with section bands and brass A–B loop bracket, tabular clock, Loop toggle, playback rate selector (`0.5x–1.25x`), and mute button.

### Tutor Chat Panel
- **Behavior:** Sticky right column with bar-range context pill, localized quick prompts, GFM Markdown rendering (headings, lists, tables, inline chord code pills), animated message entrance, 3-dot thinking indicator, and one-click copy.

## Do's and Don'ts

### Do:
- **Do** keep chord cards focused on the primary chord and confidence, revealing notes and candidates in the click-triggered detail drawer.
- **Do** animate progress and confidence indicators with `transform: scaleX()` rather than layout-triggering `width` transitions.
- **Do** expose engine/Gemini status inside the Settings popover rather than crowding the top navigation bar.

### Don't:
- **Don't** fall back to raw browser `<audio controls>` or dense multi-dozen-card chord walls.
- **Don't** use neon glow effects, dark DAW cockpits, or decorative kickers above headings.
- **Don't** hardcode Spanish-only or English-only UI copy outside `frontend/src/i18n/translations.ts`.
