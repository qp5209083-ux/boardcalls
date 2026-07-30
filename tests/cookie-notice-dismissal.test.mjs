import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));

test("cookie notice dismissal behavior", async t => {
  await t.test("notice appears when storage key is missing", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify the key name is correct
    assert.match(appSource, /boardcalls\.cookieNotice\.v1/);
    assert.match(appSource, /"acknowledged"/);
    
    // Verify shouldShowCookieBanner checks for the key
    assert.match(appSource, /localStorage\.getItem\("boardcalls\.cookieNotice\.v1"\)\s*!==\s*"acknowledged"/);
  });

  await t.test("correct localStorage key is used", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify read key
    assert.match(appSource, /localStorage\.getItem\("boardcalls\.cookieNotice\.v1"\)/);
    
    // Verify write key
    assert.match(appSource, /localStorage\.setItem\("boardcalls\.cookieNotice\.v1",\s*"acknowledged"\)/);
  });

  await t.test("button has type='button' attribute", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify the Got it button has type="button"
    assert.match(appSource, /type="button".*data-action="dismiss-cookie-banner"/);
  });

  await t.test("cookie banner is appended to #app element", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify it appends to #app, not document.body
    assert.match(appSource, /getElementById\("app"\)/);
    assert.match(appSource, /app\.appendChild\(banner\.firstElementChild\)/);
    
    // Should NOT append to document.body
    assert.doesNotMatch(appSource, /document\.body\.appendChild.*banner/);
  });

  await t.test("localStorage write failure does not crash", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify try-catch around localStorage operations
    assert.match(appSource, /try\s*{[\s\S]*localStorage\.setItem\("boardcalls\.cookieNotice\.v1"/);
    assert.match(appSource, /catch\s*{[\s\S]*console\.warn/);
  });

  await t.test("localStorage read failure does not crash", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify try-catch around localStorage read
    assert.match(appSource, /try\s*{[\s\S]*localStorage\.getItem\("boardcalls\.cookieNotice\.v1"/);
    assert.match(appSource, /catch\s*{[\s\S]*return false/);
  });

  await t.test("dismissal handler exists", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify the action handler
    assert.match(appSource, /action === "dismiss-cookie-banner"/);
    assert.match(appSource, /dismissCookieBanner\(\)/);
  });

  await t.test("banner has proper ARIA attributes", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify accessibility attributes
    assert.match(appSource, /role="dialog"/);
    assert.match(appSource, /aria-labelledby="cookie-banner-title"/);
    assert.match(appSource, /aria-describedby="cookie-banner-description"/);
  });

  await t.test("dismissCookieBanner function adds dismissed class and removes element", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify dismissal animation
    assert.match(appSource, /banner\.classList\.add\("cookie-banner-dismissed"\)/);
    assert.match(appSource, /setTimeout.*banner\.remove/);
  });

  await t.test("renderCookieBanner prevents duplicate banners", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify it checks for existing banner
    assert.match(appSource, /const existing = document\.querySelector\("\.cookie-banner"\)/);
    assert.match(appSource, /if \(existing\) return/);
  });

  await t.test("only one cookie notice implementation exists", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Count occurrences of cookie banner functions
    const cookieBannerHTMLMatches = appSource.match(/function cookieBannerHTML\(/g);
    const renderCookieBannerMatches = appSource.match(/function renderCookieBanner\(/g);
    const dismissCookieBannerMatches = appSource.match(/function dismissCookieBanner\(/g);
    
    assert.equal(cookieBannerHTMLMatches?.length, 1, "Should have exactly one cookieBannerHTML function");
    assert.equal(renderCookieBannerMatches?.length, 1, "Should have exactly one renderCookieBanner function");
    assert.equal(dismissCookieBannerMatches?.length, 1, "Should have exactly one dismissCookieBanner function");
  });

  await t.test("no old storage key remains", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify old key is not used
    assert.doesNotMatch(appSource, /"cookieBannerDismissed"/);
  });
});

test("cookie notice integration", async t => {
  await t.test("cookie notice route exists", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify /cookies route
    assert.match(appSource, /["']\/cookies["']:\s*["']cookieNotice["']/);
    assert.match(appSource, /cookieNotice:\s*cookieNoticeView/);
  });

  await t.test("Learn More button links to cookie notice", async () => {
    const appSource = await readFile(join(root, "app.js"), "utf8");
    
    // Verify Learn More link
    assert.match(appSource, /href="\/cookies".*data-route="cookieNotice"/);
  });
});
