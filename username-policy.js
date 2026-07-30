export const USERNAME_MAX_LENGTH = 20;
export const USERNAME_ALLOWED_PATTERN = /^[a-zA-Z0-9_.]+$/;
export const LOWERCASE_USERNAME_PATTERN = /^[a-z0-9_.]+$/;
export const BLOCKED_USERNAME_FRAGMENTS = Object.freeze([
  "admin", "moderator", "idiot", "nazi", "racist", "fuck", "shit"
]);

export function normalizeUsernameInput(value) {
  return String(value || "").trim();
}

export function validateUsernameLookup(value) {
  const display = normalizeUsernameInput(value);
  const canonical = display.toLowerCase();
  if (!display) return { valid: false, code: "USERNAME_REQUIRED", display, canonical };
  const letters = (display.match(/[a-z]/gi) || []).length;
  const valid = display.length <= USERNAME_MAX_LENGTH
    && letters >= 1
    && !/^\d+$/.test(display)
    && !/\._|_\./.test(display)
    && USERNAME_ALLOWED_PATTERN.test(display);
  return { valid, code: valid ? null : "INVALID_USERNAME", display, canonical };
}
