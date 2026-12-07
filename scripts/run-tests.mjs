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
  "tests/typingAudioEngine.test.ts",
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

  const compiledTest = path.join(OUT_DIR, "tests/typingAudioEngine.test.js");
  const res = spawnSync(process.execPath, ["--test", compiledTest], {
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
