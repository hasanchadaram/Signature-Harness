# Signature Harness 0.1.0 Design System

> **Deep Slate Studio** — A crisp, dark-first, mobile-first local coding and model-orchestration workbench in Deep Slate & Graphite paired with a warm Amber/Copper telemetry accent.

---

## 1. Visual Principles

1. **Tactile Telemetry** — GPU VRAM occupancy, loaded local model status, token throughput (`tok-speed`), and agentic tool steps render in crisp monospace with `tabular-nums` so hardware and session state are legible at a glance.
2. **Surface Discipline** — Structure relies on subtle slate surface steps and `1px` hairline borders rather than heavy shadows. Top status chrome uses translucent glass (`backdrop-blur-md`).
3. **Mobile-First PWA Ergonomics** — Touch targets are `40px+` on mobile, navigation collapses into a smooth drawer below `768px`, and bottom composers respect `env(safe-area-inset-bottom)`.
4. **Dark-Only Studio Focus** — Deep Slate Studio (`:root` dark theme) is the single intentional palette, keeping code diffs, terminal output, and telemetry high-contrast.

---

## 2. Color & Surface Tokens

### Deep Slate Studio (`:root`)

| Token | Hex / Value | Role |
| --- | --- | --- |
| `--sh-canvas` | `#0d0f14` | Primary workspace & chat canvas |
| `--sh-rail` | `#12151c` | Collapsible navigation rail |
| `--sh-surface` | `#171b24` | Cards, inputs, message containers |
| `--sh-elevated` | `#1f2430` | Hover states, modals, active pills |
| `--sh-well` | `#090b0f` | Code wells, logs, telemetry tracks |
| `--sh-border-subtle` | `rgba(255, 255, 255, 0.06)` | Inner card dividers & trace spines |
| `--sh-border-default` | `rgba(255, 255, 255, 0.11)` | Standard 1px borders |
| `--sh-border-strong` | `rgba(255, 255, 255, 0.22)` | Focused/active borders |
| `--sh-ink-primary` | `#f1f3f7` | Headings, prose, primary controls |
| `--sh-ink-secondary` | `#a4acbc` | Descriptions, inactive nav items |
| `--sh-ink-muted` | `#6c7588` | Timestamps, section micro-labels |
| `--sh-accent` | `#e89b48` | Warm Amber/Copper primary accent |
| `--sh-accent-strong` | `#f3b369` | Hover/highlight accent |
| `--sh-accent-ink` | `#120e08` | High-contrast text on solid accent |
| `--sh-accent-tint` | `rgba(232, 155, 72, 0.13)` | Active row & pill background |

### Semantic Telemetry Tokens

- **OK / Completed**: `#38c186`
- **Warn / Active GPU**: `#e89b48`
- **Danger / Error**: `#e56b73`
- **Stream / Running**: `#5cb2f7`

---

## 3. Typography & Telemetry

- **UI & Prose (`--font-sans`)**: `'Plus Jakarta Sans Variable', system-ui, -apple-system, sans-serif`
- **Telemetry & Code (`--font-mono`)**: `'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Consolas, monospace`
- All numeric telemetry (VRAM MiB/GiB, percentages, durations, counts, tok/s) MUST apply `tabular-nums`.

---

## 4. Layout Shell

- **Top Status Bar (`52px`)**: Translucent glass header (`backdrop-blur-md`) hosting the navigation drawer toggle, active view heading, and extension `headerSlot` contributions (`ActiveModelPill`, `VramStatusPill`).
- **Navigation Rail (`272px` desktop / slide-over drawer mobile)**: Brand mark, registered navigation views (`Chat`, `Models`), and multi-chat history list.
- **Reading Column**: Centered `max-w-3xl` chat thread with per-chat workspace & thinking bar, bottom-pinned auto-expanding composer (with Steer/Follow-up during streaming), and execution trace spines above assistant replies.
