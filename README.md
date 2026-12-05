# Neli's Story

A personal, mobile-first interactive storytelling web application built with Next.js, TypeScript, Tailwind CSS, and native WebGL.

## Current Scope

- **Phase One — Opening Experience:** Uninterrupted midnight-black initial canvas, `Cormorant Garamond` serif typography, natural punctuation-aware typewriter pacing, sequential line transitions, tap/keyboard advance, discreet skip-intro and replay controls, and `prefers-reduced-motion` support.
- **Phase Two — Procedural Stargazer Reveal:** Brief return to darkness, restrained pink ambient aura, lazy-loaded single central procedural Stargazer lily rendered in WebGL, mobile density tuning, background-tab pausing, GPU resource cleanup, and a graceful SVG fallback when WebGL is unavailable.
- **Phase Three — Sound Design Architecture:** Typed audio lifecycle contract (`src/lib/audio/types.ts`) establishing silent default playback and user-gesture unlock boundaries without introducing premature placeholder controls.

## Tech Stack

- **Framework:** Next.js 16 (App Router)
- **Language:** TypeScript (`strict: true`)
- **Styling:** Tailwind CSS v4
- **Typography:** `Cormorant Garamond` via `next/font/google`
- **Procedural Graphics:** Native WebGL & custom GLSL shaders

## Project Structure

```text
src/
  app/
    globals.css                         # Midnight theme tokens, safe-area & svh utilities
    layout.tsx                          # Root metadata, Viewport config, Cormorant Garamond font
    page.tsx                            # Main entry route
  components/
    flower/
      FlowerFallback.tsx                # Non-WebGL SVG Stargazer lily fallback
      StargazerScene.tsx                # Controlled WebGL lifecycle, ResizeObserver, cleanup
    storytelling/
      StoryExperience.tsx               # Phase orchestrator & lazy-loaded reveal choreography
      StorySequence.tsx                 # Sequential narrative state machine & interactions
      TypewriterText.tsx                # Zero-layout-shift typewriter display
  config/
    animation.ts                        # Centralized timing constants
    story.ts                            # Narrative copy and per-line timing overrides
  lib/
    animation/
      typewriter.ts                     # Punctuation-aware character pacing calculation
      usePrefersReducedMotion.ts        # SSR-safe reduced-motion subscription
    audio/
      types.ts                          # Phase Three sound architecture contract
    flower/
      stargazerGeometry.ts              # Single-flower procedural geometry & coloring
      stargazerShaders.ts               # GLSL vertex/fragment shaders with reveal & motion uniforms
  types/
    story.ts                            # Shared narrative configuration types
```

## Stargazer Lily Attribution

The procedural 3D Stargazer lily geometry and point-line shader aesthetic are adapted from the original WebGL implementation by **divyashrma18**:

- **Original Repository:** <https://github.com/divyashrma18/lily/>
- **Permission:** Used and modified with explicit permission obtained from the original author.

### Summary of Modifications

- Isolated a single central Stargazer lily (`Option A` composition) in `src/lib/flower/stargazerGeometry.ts`, removing the additional blooming flowers, wilted flower, bud, stems, and leaves.
- Adjusted flower orientation, camera projection, and point-size scaling for mobile portrait (`320px+`) and desktop viewports.
- Added `uReveal` (gradual materialization and subtle inward settle) and `uMotion` (`prefers-reduced-motion` static frame support) uniforms in `src/lib/flower/stargazerShaders.ts`.
- Wrapped WebGL initialization, `ResizeObserver`, `pointermove` parallax, `visibilitychange` pausing, context-loss handling, and GPU buffer/shader disposal inside `src/components/flower/StargazerScene.tsx`, paired with lazy loading via `next/dynamic` and an SVG fallback (`src/components/flower/FlowerFallback.tsx`).

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in a browser (mobile viewport inspection recommended).

## Validation & Production Build

```bash
npm run lint
npx tsc --noEmit
npm run build
npm run start
```
