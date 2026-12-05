# Neli's Story

A personal, mobile-first interactive storytelling web application built with Next.js, TypeScript, Tailwind CSS, and procedural WebGL graphics.

## Overview

Neli's Story opens onto an uncluttered midnight-black canvas with restrained romantic serif typography, sequential narrative pacing, and a procedural 3D Stargazer lily reveal.

## Tech Stack

- **Framework:** Next.js (App Router)
- **Language:** TypeScript
- **Styling:** Tailwind CSS
- **Procedural Graphics:** Native WebGL / GLSL shaders

## Project Structure

```text
src/
  app/            # Next.js App Router entrypoints and global styles
  components/     # UI, storytelling, flower, and audio architecture components
  config/         # Narrative copy and animation timing configuration
  lib/            # Procedural WebGL and audio utilities
  types/          # Shared TypeScript interfaces
```

## Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in a browser (mobile viewport recommended).

## Validation

```bash
npm run lint
npx tsc --noEmit
npm run build
```
