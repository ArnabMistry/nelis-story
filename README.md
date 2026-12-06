# Neli's Story — Strangers Until October

A personal, mobile-first interactive storytelling web application built with Next.js, TypeScript, Tailwind CSS, and native WebGL.

## Opening Experience

- **Prologue & Name Retention:** Opens onto a `#050505` midnight-black canvas with `Cormorant Garamond` serif typography (`#F5EDE4`), presenting four sequential statements using the grapheme-based layout-preserving typewriter (`TypewriterText.tsx` & `typewriter.ts`) culminating in *"Until one October, the universe led me to Neli."* — where surrounding words dissolve into darkness while `Neli` remains stationary in crimson (`#B21F3B`).
- **Interactive Awakening & Reversible 1-to-4 Bouquet:** A solitary Stargazer floats with subtle glowing pollen. A one-time visual invitation particle drifts outward and fills a luminous ring. Touching and holding anywhere gathers champagne-pink ripples and draws a curved Bezier energy filament into the flower's heart, illuminating its stamens and petals before triggering the continuous, reversible 4-phase bouquet transformation (`single` ↔ `expanding` ↔ `bouquet` ↔ `collapsing`) and the closing title card (*"Strangers Until October — A story yet to unfold."*).
- **Accessibility & Fallback:** Full `prefers-reduced-motion` support, keyboard-accessible flower activation (`Enter` / `Space`), polite screen-reader announcements, and an SVG 1-to-4 bouquet fallback (`src/components/flower/FlowerFallback.tsx`) when WebGL is unavailable.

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
    globals.css                         # #050505 theme tokens, safe-area & svh utilities
    layout.tsx                          # Root metadata, Viewport config, Cormorant Garamond font
    page.tsx                            # Main entry route
  components/
    flower/
      FlowerFallback.tsx                # Non-WebGL SVG 1-to-4 Stargazer lily fallback
      StargazerScene.tsx                # Single WebGL context lifecycle, pointer parallax, bouquet animation
    storytelling/
      StoryExperience.tsx               # Explicit OpeningState orchestrator & title reveal
      StorySequence.tsx                 # Preserved chapter typewriter engine
      TypewriterText.tsx                # Layout-preserving grapheme typewriter with name retention
  config/
    animation.ts                        # Centralized timing constants
    story.ts                            # Opening script, title copy, and chapter defaults
  lib/
    animation/
      typewriter.ts                     # Grapheme segmentation & punctuation pacing
      usePrefersReducedMotion.ts        # SSR-safe reduced-motion subscription
    audio/
      types.ts                          # Sound architecture contract (silent by default)
    flower/
      awakeningRenderer.ts              # Single-context WebGL pollen, demo ring, ripple & curved stream
      stargazerGeometry.ts              # 4-flower & 4-stem procedural geometry with per-vertex metadata
      stargazerShaders.ts               # GLSL vertex/fragment shaders for awakening, bloom & pullback
  types/
    story.ts                            # OpeningState & narrative configuration types
```

## Stargazer Lily Attribution

The procedural 3D Stargazer lily geometry and point-line shader aesthetic are adapted from the original WebGL implementation by **divyashrma18**:

- **Original Repository:** <https://github.com/divyashrma18/lily/>
- **Permission:** Used and modified with explicit permission obtained from the original author.

### Summary of Modifications

- Restructured `src/lib/flower/stargazerGeometry.ts` to pack a solitary hero Stargazer (`Flower 0`) first for lightweight initial drawing, followed by four curved Bezier stems and three companion Stargazers (`Flowers 1–3`) in the same shared buffers with per-vertex metadata (`aMeta`).
- Extended `src/lib/flower/stargazerShaders.ts` to support single-context 1-to-4 botanical growth: hero petal expansion, staggered stem emergence with root-shadow fade, staggered bud-to-bloom petal unfolding, camera pull-back, pointer parallax, and `prefers-reduced-motion` static rendering.
- Managed WebGL initialization, `ResizeObserver`, unified pointer events, `visibilitychange` pausing, context-loss recovery, and GPU disposal inside `src/components/flower/StargazerScene.tsx`, paired with lazy loading (`next/dynamic`) and a 1-to-4 SVG fallback (`src/components/flower/FlowerFallback.tsx`).
- Integrated subtle champagne-pink touch ripples, invitation ring, glowing pollen, and curved energy filament into the same WebGL context (`src/lib/flower/awakeningRenderer.ts`), drawing selective inspiration from React Bits (`GlowCursor` and `SplashCursor`) without duplicating WebGL contexts or animation loops.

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
