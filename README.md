# Neli's Story — Strangers Until October

A personal, mobile-first interactive storytelling web application dedicated to Neli (Jenela), built with Next.js, TypeScript, Tailwind CSS, and native WebGL.

## Experience Sequence

1. **Scene 1 — Opening Cinematic:** Uninterrupted `#08080C` midnight canvas presenting four sequential statements via the grapheme-based layout-preserving typewriter (`TypewriterText.tsx`), culminating in *"Until one October, the universe led me to Neli."* with `Neli` retained stationary in `#B21F3B` crimson while surrounding text dissolves, plus a discreet `Skip` control.
2. **Scene 2 & 3 — Single Stargazer & The Awakening:** A solitary procedural WebGL Stargazer floats with subtle glowing pollen and a centered below-petal invitation ring (*"A little touch from you, and something beautiful will bloom."*). Touching and holding anywhere on the screen gathers champagne-pink ripples and draws a curved Bezier energy filament into the flower's heart, illuminating its stamens, petals, and stem.
3. **Scene 4 — Four-Flower Bouquet Reveal:** Seamlessly transforms the single Stargazer into a natural four-flower bouquet (preserving reversible `single ↔ bouquet` interaction).
4. **Scene 5 — Light-Written Personal Message:** Sequentially writes *"For my Nelicat."* (`Nelicat` in `#D88A9B` Muted Rose), *"I wish I could place these in your hands myself."*, and *"With love, Arnab."* via a moving champagne-pink ray of light and drifting motes over a single lightweight 2D overlay canvas.
5. **Scene 6 & 7 — Hand-Drawn Heart & Journey:** A small, slightly imperfect `#B21F3B` crimson SVG heart sketches itself below the signature, performs one gentle heartbeat, and settles into a quiet pulse. Activating the heart sends a glowing crimson particle arcing across the midnight sky as the bouquet, message, and heart dissolve into `#08080C`, transitioning cleanly to the reusable **Two-Month Anniversary Letter** stage (`AnniversaryLetterStage.tsx`).

## Design System

- **Typography:** `Cormorant Garamond` (primary literary serif) and `DM Sans` (sparingly for metadata and micro-controls).
- **Palette:** Midnight (`#08080C`), Deep Midnight (`#101014`), Warm Ivory (`#F5EDE4`), Muted Rose (`#D88A9B`), Stargazer Crimson (`#B21F3B`), Dusty Mauve (`#A994A5`).

## Project Structure

```text
src/
  app/
    globals.css                         # Midnight palette tokens, literary & heart animations
    layout.tsx                          # Root metadata, Viewport config, Cormorant Garamond & DM Sans
    page.tsx                            # Main entry route
  components/
    bouquet/
      BouquetMessageOverlay.tsx         # 2D canvas light-writing reveal & Scene 7 particle journey
      HandDrawnHeart.tsx                # Imperfect self-sketching #B21F3B SVG heart control
    flower/
      FlowerFallback.tsx                # Non-WebGL SVG 1-to-4 Stargazer lily fallback
      StargazerScene.tsx                # Single WebGL context lifecycle, pointer parallax, bouquet animation
    letter/
      AnniversaryLetterStage.tsx        # Reusable Two-Month Anniversary Letter destination stage
    storytelling/
      StoryExperience.tsx               # Explicit OpeningState orchestrator across Scenes 1–7
      StorySequence.tsx                 # Preserved chapter typewriter engine
      TypewriterText.tsx                # Layout-preserving grapheme typewriter with name retention
  config/
    animation.ts                        # Centralized timing constants
    story.ts                            # Opening script, bouquet message, letter metadata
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
