---
name: "LifeOS — Minimalist Fintech"
description: "Clean, high-trust minimalist fintech design system for LifeOS with soft off-white surfaces, crisp white cards, deep slate typography, and emerald green accents."
---

## Overview

LifeOS is a personal finance and life assistant designed to make daily money management calm, transparent, and effortless. The interface embodies a **Minimalist Fintech** aesthetic: generous whitespace, crisp white card containers resting on a soft off-white canvas, deep slate typography for effortless readability, and vibrant emerald green reserved for primary actions and trust signals.

Every screen prioritizes clarity and emotional reassurance—avoiding visual clutter, heavy gradients, or aggressive salesy chrome—so users feel in complete control of their financial data from the very first tap.

## Colors

The palette preserves LifeOS's exact brand anchors: **Soft Off-White** (`#F8FAFC`) for the app canvas, **Crisp White** (`#FFFFFF`) for elevated cards and inputs, **Deep Slate** (`#0F172A`) for primary ink, and **Emerald Green** (`#10B981`) for primary CTAs and brand accents. Companion neutrals and deeper emerald tones are drawn from the tonal spread to guarantee WCAG AA contrast across all text, borders, and interactive states.

```yaml
colors:
  emerald-green: "#10B981"
  on-emerald-green: "#002113"
  emerald-deep: "#006C49"
  emerald-tint: "#E5F5E9"
  soft-off-white: "#F8FAFC"
  crisp-white: "#FFFFFF"
  deep-slate: "#0F172A"
  slate-muted: "#565E74"
  slate-subtle: "#CBD5E1"
  slate-border: "#E2E8F0"
  slate-track: "#F1F5F9"
  amber-alert: "#B45309"
  amber-tint: "#FEF3C7"
  error: "#BA1A1A"
  error-tint: "#FEE2E2"
  on-error: "#FFFFFF"
```

## Typography

LifeOS uses **Inter** across all display, heading, body, and label roles for its crisp geometric proportions, open apertures, and tabular numeral clarity. Every heading above `32px` includes a `-mobile` counterpart, and body copy maintains comfortable line heights for mobile legibility.

```yaml
typography:
  headline-lg:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 700
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-md:
    fontFamily: "Inter"
    fontSize: 22px
    fontWeight: 700
    lineHeight: 28px
    letterSpacing: -0.3px
  title-md:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: -0.1px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 21px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 19px
    letterSpacing: 0px
  label-lg:
    fontFamily: "Inter"
    fontSize: 15px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0px
  label-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0px
  label-sm:
    fontFamily: "Inter"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.1px
```

## Layout & Spacing

LifeOS targets mobile-first viewports (`390px` width) using a single-column **Fluid Grid** with `20px`–`24px` horizontal page margins and a strict `4px` / `8px` spacing rhythm. Sibling elements are spaced via `gap` utilities rather than ad-hoc margins, keeping card internals compact (`16px`–`20px` padding) while leaving generous breathing room around the primary focal card.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 32px
  page-margin: 20px
```

## Elevation & Depth

Hierarchy is established primarily through **tonal surface contrast** (Crisp White `#FFFFFF` cards over Soft Off-White `#F8FAFC` canvas) paired with **hairline borders** (`1px solid #E2E8F0`) and subtle, diffused ambient shadows (`0 4px 20px -2px rgba(15, 23, 42, 0.04)`). Avoid heavy drop shadows or glassmorphic blurs.

## Shapes

Cards, primary buttons, and segmented tab containers use **16px rounded corners** (`rounded-lg`) as the signature geometric motif. Nested elements—such as individual segmented tab pills and text inputs—step down to `12px` (`rounded-md`) for clean concentric alignment, while small checkboxes use `6px` (`rounded-sm`).

```yaml
rounded:
  sm: 6px
  DEFAULT: 12px
  md: 12px
  lg: 16px
  xl: 20px
  full: 9999px
```

## Motion & Micro-interaction

Interactions are crisp, immediate, and understated. Tab switches, button presses, and password visibility toggles respond within `150ms` using `ease-out` curves, animating only `opacity`, `transform`, and color properties. All motion respects `prefers-reduced-motion`.

```yaml
motion:
  state-change:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 220ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

- **Tone of voice:** Calm, transparent, and reassuring. Speak plainly about money and privacy without jargon or hype.
- **Capitalisation:** Sentence case for body copy, form labels, and compliance statements; Title Case for primary action buttons ("Create Account", "Log In") and brand headers.
- **Action labels:** Clear verb-first phrases ("Create Account", "Continue with Google") rather than generic "Submit" or "OK".
- **Privacy & trust:** State data-handling guarantees directly and concisely ("We never store your bank passwords or full card numbers.").

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Checkbox** → `@components/checkbox.html` — `checkbox-standard`, `checkbox-group`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
