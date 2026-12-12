import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import ts from "typescript";

const ROOT = process.cwd();
const OUT_DIR = path.join(os.tmpdir(), `nelis-story-test-${process.pid}`);

const FILES = [
  "src/lib/audio/useSoundPreference.ts",
  "src/lib/audio/typingAudioEngine.ts",
  "src/lib/interaction/useAutomaticMockTouches.ts",
  "src/lib/cosmic/preludeInput.ts",
  "src/lib/cosmic/TouchRipple.ts",
  "src/lib/cosmic/ConvergenceParticles.ts",
  "src/lib/cosmic/CosmicTimeline.ts",
  "src/lib/bouquet/heartSwarmReveal.ts",
  "src/lib/flower/awakeningState.ts",
  "src/lib/flower/stargazerGeometry.ts",
  "src/lib/flower/stargazerPrewarm.ts",
  "src/lib/flower/stargazerShaders.ts",
  "src/lib/letter/signatureSvg.ts",
  "src/config/animation.ts",
  "src/config/anniversaryLetter.ts",
  "tests/typingAudioEngine.test.ts",
  "tests/cosmicPrelude.test.ts",
  "tests/stargazerAwakening.test.ts",
  "tests/heartSwarmReveal.test.ts",
  "tests/anniversaryLetter.test.ts",
  "tests/signatureSvg.test.ts",
];

fs.rmSync(OUT_DIR, { recursive: true, force: true });

try {
  const compilerOptions = {
    target: ts.ScriptTarget.ES2020,
    module: ts.ModuleKind.CommonJS,
    moduleResolution: ts.ModuleResolutionKind.Node10,
    esModuleInterop: true,
    strict: true,
    skipLibCheck: true,
    outDir: OUT_DIR,
    rootDir: ROOT,
  };

  const host = ts.createCompilerHost(compilerOptions);
  const program = ts.createProgram(
    FILES.map((f) => path.join(ROOT, f)),
    compilerOptions,
    host
  );
  const emitResult = program.emit();
  const diagnostics = ts
    .getPreEmitDiagnostics(program)
    .concat(emitResult.diagnostics);

  if (diagnostics.length > 0) {
    for (const d of diagnostics) {
      const msg = ts.flattenDiagnosticMessageText(d.messageText, "\n");
      console.error(msg);
    }
    process.exit(1);
  }

  const compiledTests = [
    path.join(OUT_DIR, "tests/typingAudioEngine.test.js"),
    path.join(OUT_DIR, "tests/cosmicPrelude.test.js"),
    path.join(OUT_DIR, "tests/stargazerAwakening.test.js"),
    path.join(OUT_DIR, "tests/heartSwarmReveal.test.js"),
    path.join(OUT_DIR, "tests/anniversaryLetter.test.js"),
    path.join(OUT_DIR, "tests/signatureSvg.test.js"),
  ];
  const res = spawnSync(process.execPath, ["--test", ...compiledTests], {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_PATH: path.join(ROOT, "node_modules"),
    },
  });
  process.exit(res.status ?? 1);
} finally {
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
}
