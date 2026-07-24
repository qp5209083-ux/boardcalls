import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("mobile live games use safe areas and a square viewport-bound board", async () => {
  const styles = await readFile(new URL("../styles.css", import.meta.url), "utf8");
  const mobile = styles.slice(styles.indexOf("@media (max-width: 620px)"));

  assert.match(styles, /min-height:\s*100dvh/);
  assert.match(styles, /env\(safe-area-inset-bottom, 0px\)/);
  assert.match(mobile, /\.game-content\s*\{[^}]*overflow-x:\s*clip/);
  assert.match(mobile, /\.board-wrap\s*\{[^}]*max-width:\s*calc\(100vw - 12px\)/);
  assert.match(mobile, /\.chess-board\s*\{[^}]*aspect-ratio:\s*1 \/ 1/);
  assert.match(mobile, /\.game-panel\s*\{[^}]*46dvh/);
  const boardWrapMatch = mobile.match(/\.board-wrap\s*\{([^}]*)\}/);
  assert.ok(boardWrapMatch, "board-wrap must be defined in mobile breakpoint");
  assert.ok(boardWrapMatch[1].includes("margin-inline: auto"), "board must be centered");
});
