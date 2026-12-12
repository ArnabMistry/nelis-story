import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  evaluateTracerFrame,
  parseSignatureSvg,
} from "../src/lib/letter/signatureSvg";

test("parseSignatureSvg extracts exact geometry and sequential drawing windows from public/animation/arnab-signature.svg", () => {
  const svgPath = path.join(
    process.cwd(),
    "public/animation/arnab-signature.svg"
  );
  assert.equal(fs.existsSync(svgPath), true);

  const raw = fs.readFileSync(svgPath, "utf8");
  const parsed = parseSignatureSvg(raw);

  assert.equal(parsed.viewBox, "0 0 1125 671");
  assert.equal(parsed.width, 1125);
  assert.equal(parsed.height, 671);
  assert.equal(parsed.inkStroke, "#FFFFFF");
  assert.ok(Math.abs(parsed.durationMs - 7108.9) < 1);
  assert.equal(parsed.inkPaths.length, 288);
  assert.equal(parsed.tracerPaths.length, 11);

  for (let i = 0; i < parsed.inkPaths.length; i++) {
    const seg = parsed.inkPaths[i];
    assert.ok(seg.d.startsWith("M"));
    assert.ok(seg.strokeWidth > 0);
    assert.ok(seg.startFrac >= 0 && seg.startFrac < seg.endFrac);
    assert.ok(seg.endFrac <= 1);
  }

  // Last ink stroke finishes around ~67.19% of duration so completed signature holds until end
  const lastInk = parsed.inkPaths[parsed.inkPaths.length - 1];
  assert.ok(lastInk.endFrac > 0.65 && lastInk.endFrac < 0.72);

  // Tracer fades to 0 by completion (t = 1)
  for (const tracer of parsed.tracerPaths) {
    assert.ok(tracer.frames.length >= 3);
    const endState = evaluateTracerFrame(tracer.frames, 1);
    assert.equal(endState.opacity, 0);
  }
});
