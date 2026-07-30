import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { Keyboard, KeyboardResize } from "@capacitor/keyboard";
import { Network } from "@capacitor/network";
import { SplashScreen } from "@capacitor/splash-screen";
import { StatusBar, Style } from "@capacitor/status-bar";
import { Browser } from "@capacitor/browser";

const apiOrigin = __BOARDCALL_API_ORIGIN__;
const publicOrigin = __BOARDCALL_PUBLIC_ORIGIN__;

window.__BOARDCALL_NATIVE_CONFIG__ = Object.freeze({
  platform: Capacitor.getPlatform(),
  apiOrigin,
  publicOrigin,
  isNative: Capacitor.isNativePlatform(),
  localPracticeEngine: "/stockfish/stockfish-18-lite-single.js"
});

if (Capacitor.isNativePlatform()) {
  document.documentElement.classList.add("capacitor-native");
  document.documentElement.classList.add("platform-" + Capacitor.getPlatform());
}

window.__BOARDCALL_NATIVE_NETWORK_READY__ = Network.getStatus().then(status => {
  publishNetwork(status);
  return status;
}).catch(() => null);

// Deep link handling
function boardCallPath(input) {
  try {
    const url = new URL(input);
    if (!["boardcalls.com", "www.boardcalls.com"].includes(url.hostname)) return null;
    const allowed = ["/", "/practice", "/privacy-policy", "/terms-of-play", "/cookies"];
    if (allowed.includes(url.pathname) || /^\/(u|profile)\//.test(url.pathname)) {
      return `${url.pathname}${url.search}${url.hash}`;
    }
  } catch {}
  return null;
}

function publishDeepLink(url) {
  try {
    const parsed = new URL(url);
    // Handle OAuth callback deep link
    if (parsed.protocol === "boardcalls:" && parsed.hostname === "auth" && parsed.pathname === "/callback") {
      const token = parsed.searchParams.get("token");
      if (token) {
        window.__BOARDCALL_NATIVE_OAUTH_TOKEN__ = token;
        window.dispatchEvent(new CustomEvent("boardcall:native-oauth-callback", { detail: { token } }));
        return;
      }
    }
    const path = boardCallPath(url);
    if (!path) return;
    window.__BOARDCALL_PENDING_NATIVE_PATH__ = path;
    window.dispatchEvent(new CustomEvent("boardcall:native-deep-link", { detail: { path } }));
  } catch {}
}

function publishNetwork(status) {
  window.__BOARDCALL_NATIVE_NETWORK__ = status;
  window.dispatchEvent(new CustomEvent("boardcall:native-network", { detail: status }));
}

// Open OAuth links in system browser instead of WebView
document.addEventListener("click", (event) => {
  const oauthLink = event.target.closest('a[href*="/api/auth/oauth/google/start"]');
  if (!oauthLink) return;
  event.preventDefault();
  const href = oauthLink.getAttribute("href") || "/api/auth/oauth/google/start";
  const url = new URL(href, window.location.origin);
  if (!url.searchParams.has("platform")) url.searchParams.set("platform", "android");
  Browser.open({ url: url.toString() }).catch(() => {
    window.open(url.toString(), "_system");
  });
}, true);

// Status bar syncing
function syncSystemBars(resolvedTheme) {
  const resolved = resolvedTheme === "midnight" ? "midnight" : resolvedTheme === "dark" ? "dark" : "light";
  const dark = resolved !== "light";
  void StatusBar.setStyle({ style: dark ? Style.Light : Style.Dark }).catch(() => {});
  void StatusBar.setBackgroundColor({ color: resolved === "midnight" ? "#030806" : dark ? "#081b16" : "#f7faf8" }).catch(() => {});
}

syncSystemBars(document.documentElement.dataset.themeVariant);
window.addEventListener("boardcall:theme", event => syncSystemBars(event.detail?.resolved));

// Capacitor plugin setup
void Keyboard.setResizeMode({ mode: KeyboardResize.Native }).catch(() => {});
void Network.addListener("networkStatusChange", publishNetwork);
void App.addListener("appStateChange", ({ isActive }) => {
  window.dispatchEvent(new CustomEvent("boardcall:native-app-state", { detail: { isActive } }));
});
void App.addListener("appUrlOpen", ({ url }) => publishDeepLink(url));
void App.getLaunchUrl().then(result => result?.url && publishDeepLink(result.url)).catch(() => {});
void App.addListener("backButton", async ({ canGoBack }) => {
  const handled = window.BoardCallAndroid?.handleBack?.();
  if (handled) return;
  if (canGoBack) window.history.back();
  else await App.minimizeApp();
});

// Splash screen hiding
let splashHideStarted = false;
const hideSplash = async () => {
  if (splashHideStarted) return;
  splashHideStarted = true;
  try { await SplashScreen.hide({ fadeOutDuration: 200 }); } catch { splashHideStarted = false; }
};
void hideSplash();
document.addEventListener("DOMContentLoaded", hideSplash, { once: true });
window.addEventListener("load", hideSplash, { once: true });
window.addEventListener("pageshow", hideSplash, { once: true });
window.setTimeout(hideSplash, 1500);
