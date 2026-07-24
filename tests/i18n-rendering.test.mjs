import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const appSource = await readFile(new URL("../app.js", import.meta.url), "utf8");

test("no t() call is inside a single-quoted string (would render as raw code in UI)", () => {
  const lines = appSource.split("\n");
  const violations = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const singleQuoteMatches = [...line.matchAll(/'[^'`]*\$\{t\([^)]+\)[^'`]*'/g)];
    for (const m of singleQuoteMatches) {
      violations.push({ line: i + 1, snippet: m[0].slice(0, 120) });
    }
  }
  assert.deepEqual(violations, [], "t() calls inside single-quoted strings are not interpolated");
});

test("no HTML attribute uses placeholder=t(...) or aria-label=t(...) without ${} wrapper", () => {
  const regex = /(?:placeholder|aria-label)=t\(/g;
  let match;
  const violations = [];
  while ((match = regex.exec(appSource)) !== null) {
    const lineNum = appSource.slice(0, match.index).split("\n").length;
    violations.push({ line: lineNum, snippet: appSource.slice(match.index, match.index + 80) });
  }
  assert.deepEqual(violations, [], "HTML attributes must use ${t(...)} for interpolation");
});

test("no bare t() as raw text output in HTML template strings (missing ${} wrapper)", () => {
  const lines = appSource.split("\n");
  const violations = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const matches = [...line.matchAll(/>\s*t\("[a-z]/g)];
    for (const m of matches) {
      const before = line.slice(Math.max(0, m.index - 10), m.index + 1);
      if (before.includes("${")) continue;
      violations.push({ line: i + 1, snippet: line.slice(Math.max(0, m.index - 20), m.index + 80) });
    }
  }
  assert.deepEqual(violations, [], "bare t(...) after > in templates must be wrapped in ${}");
});

test("no redundant t(key, t(key, ...)) nesting with identical keys", () => {
  const regex = /t\("([^"]+)",\s*t\("\1"/g;
  let match;
  const violations = [];
  while ((match = regex.exec(appSource)) !== null) {
    const lineNum = appSource.slice(0, match.index).split("\n").length;
    violations.push({ line: lineNum, snippet: match[0] });
  }
  assert.deepEqual(violations, [], "redundant nested t() with same key wastes computation");
});

test("youBadge uses backtick interpolation (not single-quote string)", () => {
  const youBadgeLine = appSource.split("\n").find(l => l.includes("youBadge"));
  assert.ok(youBadgeLine, "youBadge reference must exist");
  assert.match(youBadgeLine, /\$\{t\("game\.youBadge",\s*"You"\)\}/, "youBadge must use ${t()} interpolation");
  assert.doesNotMatch(youBadgeLine, /'\$\{t\("game\.youBadge"/, "youBadge must NOT be in a single-quoted string");
});

test("all 20 locales have the same number of translation rows", async () => {
  const i18nSource = await readFile(new URL("../i18n.js", import.meta.url), "utf8");
  const rowsMatch = i18nSource.match(/const rows = \{([\s\S]*?)\n\};/);
  assert.ok(rowsMatch, "rows object must exist");
  const localePattern = /(\w[\w-]*):\s*\[/g;
  let m;
  const counts = {};
  while ((m = localePattern.exec(rowsMatch[1])) !== null) {
    const key = m[1];
    const start = rowsMatch[1].indexOf("[", m.index);
    const depth = rowsMatch[1].indexOf("]", start);
    const content = rowsMatch[1].slice(start + 1, depth);
    const count = content.split(",").length;
    counts[key] = count;
  }
  const locales = Object.keys(counts);
  assert.ok(locales.length >= 19, `must have at least 19 locales, found ${locales.length}`);
  const enCount = counts.en;
  for (const locale of locales) {
    assert.equal(counts[locale], enCount, `locale ${locale} has ${counts[locale]} rows, expected ${enCount} (same as en)`);
  }
});

test("no raw i18n key strings visible as literal text in HTML output", () => {
  assert.doesNotMatch(appSource, /['"]>\s*t\("[a-z]+\.[a-z]+['"]/, "raw t() key rendered as visible text after > in HTML");
});

test("no [object Object] rendering patterns in the codebase", () => {
  assert.doesNotMatch(appSource, /\[object Object\]/);
});
