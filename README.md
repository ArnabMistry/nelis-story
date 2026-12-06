# Neli's Story — Strangers Until October

A personal, mobile-first interactive storytelling web application dedicated to Neli (Jenela), built with Next.js, TypeScript, Tailwind CSS, and native WebGL.

## Experience Sequence

1. **Scene 1 — Opening Cinematic:** Uninterrupted `#08080C` midnight canvas presenting four sequential statements via the grapheme-based layout-preserving typewriter (`TypewriterText.tsx`), culminating in *"Until one October, the universe led me to Neli."* with `Neli` retained stationary in `#B21F3B` crimson while surrounding text dissolves, plus a discreet `Skip` control.
2. **Scene 2 & 3 — Single Stargazer & The Awakening:** A solitary procedural WebGL Stargazer floats with subtle glowing pollen and a centered below-petal invitation ring (*"A little touch from you, and something beautiful will bloom."*). Touching and holding anywhere on the screen gathers champagne-pink ripples and draws a curved Bezier energy filament into the flower's heart, illuminating its stamens, petals, and stem.
3. **Scene 4 — Four-Flower Bouquet Reveal:** Seamlessly transforms the single Stargazer into a natural four-flower bouquet (preserving reversible `single ↔ bouquet` interaction).
4. **Scene 5 & 6 — Light-Written Message & Ambient Heart:** Sequentially writes *"For my Nelicat."* (`Nelicat` in `#D88A9B` Muted Rose), *"I wish I could place these in your hands myself."*, and *"With love, Arnab."* via a moving champagne-pink ray of light, then sketches a slightly imperfect `#B21F3B` crimson SVG heart surrounded by delicate floating firefly particles (`BouquetMessageOverlay.tsx`).
5. **Scene 7 — Vertical Launch, Eight-Ray Firework & Handwritten Anniversary Letter:** Activating the heart stops ambient fireflies and launches a bright spark from the SVG heart's viewport centre into the upper sky while the bouquet and message fade into `#08080C`. Coordinated by GSAP and a unified Canvas 2D engine (`ParticleEngine.ts`, `FireworkRaySystem.ts`), the spark erupts into **eight distinct radial rays** (`24°` base rotation, `45°` angular separation). At radial peak, those exact eight moving stream tips smoothly bend inward as eight persistent luminous **writing heads** (`WritingHead.ts`, `WritingTaskScheduler.ts`) tracing genuine single-line calligraphy strokes from Tegaki's `ems-allure` stroke dataset (`HandwritingPathSource.ts`), writing **"two months of us ♡"**, **"to my babee,"**, **"happy two months, my love."**, and progressively revealing the full scrollable letter into crisp selectable `Cormorant Garamond` HTML (`AnniversaryLetterScene.tsx`).

## Design System

- **Typography:** `Cormorant Garamond` (primary literary serif) and `DM Sans` (sparingly for metadata and micro-controls).
- **Palette:** Midnight (`#08080C`), Deep Midnight (`#101014`), Warm Ivory (`#F5EDE4`), Muted Rose (`#D88A9B`), Stargazer Crimson (`#B21F3B`), Dusty Mauve (`#A994A5`), Champagne Light (`#F4DCCB`).

## Project Structure

```text
src/
  app/
    globals.css                         # Midnight palette tokens, literary, letter & heart animations
    layout.tsx                          # Root metadata, Viewport config, Cormorant Garamond & DM Sans
    page.tsx                            # Main entry route
  components/
    bouquet/
      BouquetMessageOverlay.tsx         # 2D canvas light-writing reveal & ambient heart fireflies
      HandDrawnHeart.tsx                # Imperfect self-sketching #B21F3B SVG heart control
    flower/
      FlowerFallback.tsx                # Non-WebGL SVG 1-to-4 Stargazer lily fallback
      StargazerScene.tsx                # Single WebGL context lifecycle, pointer parallax, bouquet animation
    letter/
      AnniversaryLetterScene.tsx        # Unified spark, firework, and progressive letter orchestrator
      ParticleTextReveal.tsx            # Crisp Cormorant Garamond HTML text sections & GSAP fades
    storytelling/
      StoryExperience.tsx               # Explicit OpeningState orchestrator across Scenes 1–7
      StorySequence.tsx                 # Preserved chapter typewriter engine
      TypewriterText.tsx                # Layout-preserving grapheme typewriter with name retention
  config/
    animation.ts                        # Centralized timing constants
    anniversaryLetter.ts                # Decoupled verbatim two-month anniversary letter content
    story.ts                            # Opening script, bouquet message, opening metadata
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
    letter/
      FireworkRaySystem.ts              # Vertical launch spark & 8-ray celestial firework streams
      HandwritingPathSource.ts          # Ordered single-line cursive stroke retrieval (Tegaki ems-allure)
      ParticleEngine.ts                 # Bounded-pool Canvas 2D firework, pen-tip trails & ink settling
      TextTargetSampler.ts              # Preserved offscreen canvas pixel sampler (legacy fallback)
      WritingHead.ts                    # Persistent moving luminous pen tip state & Bezier glides
      WritingTaskScheduler.ts           # Reading-order non-conflicting stroke distribution (8 heads)
  types/
    story.ts                            # OpeningState & narrative configuration types
```

## Stargazer Lily Attribution

The procedural 3D Stargazer lily geometry and point-line shader aesthetic are adapted from the original WebGL implementation by **divyashrma18**:

- **Original Repository:** <https://github.com/divyashrma18/lily/>
- **Permission:** Used and modified with explicit permission obtained from the original author.

Awakening energy trail and touch ripple interactions draw selective inspiration from React Bits (`GlowCursor` and `SplashCursor`), integrated cleanly into the existing WebGL context without duplicate WebGL canvases.

## Local Development & Validation

```bash
npm install
npm run dev        # Local development at http://localhost:3000
npm run lint       # ESLint check
npx tsc --noEmit   # TypeScript strict check
npm run build      # Production build
npm run start      # Production server at http://localhost:3000
```
