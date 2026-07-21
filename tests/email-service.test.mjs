import assert from "node:assert/strict";
import test from "node:test";
import { buildBoardCallEmail, createEmailSender, EmailDeliveryError } from "../email-service.mjs";

test("BoardCalls password email is branded, responsive, and uses a readable four-digit code", () => {
  const email = buildBoardCallEmail({ code: "8559", purpose: "reset-password" });
  assert.equal(email.subject, "Your BoardCalls password reset code");
  assert.match(email.text, /8559/);
  assert.match(email.text, /expires in 10 minutes/);
  assert.match(email.text, /Do not share this code with anyone/);
  assert.match(email.html, /<meta name="viewport"/);
  assert.match(email.html, />BoardCalls</);
  assert.match(email.html, />Password reset code</);
  assert.match(email.html, />8559</);
  assert.match(email.html, /&copy; BoardCalls/);
  assert.doesNotMatch(email.html, /Green Gambit|Chess App|Test App|Demo App/);
});

test("welcome email has the required professional BoardCalls content and call to action", () => {
  const email = buildBoardCallEmail({ purpose: "welcome", username: "rookie_mia" });
  assert.equal(email.subject, "Welcome to BoardCalls");
  assert.match(email.text, /Hi rookie_mia/);
  assert.match(email.text, /where chess meets real connection/);
  assert.match(email.text, /https:\/\/boardcalls\.com/);
  assert.match(email.html, /Open BoardCalls/);
  assert.match(email.html, /You received this email because you created a BoardCalls account/);
  assert.match(email.html, /<meta name="viewport"/);
  assert.doesNotMatch(email.subject + email.html, /Green Gambit|Chess App|Test App|Demo App/);
});

test("configured sender posts welcome and password email payloads to the real Resend API", async () => {
  const captured = [];
  const deliveryEvents = [];
  const sender = createEmailSender({
    EMAIL_PROVIDER: "resend",
    EMAIL_PROVIDER_API_KEY: "test-provider-key",
    EMAIL_FROM_NAME: "BoardCalls",
    EMAIL_FROM_ADDRESS: "no-reply@boardcalls.com",
    APP_URL: "https://boardcalls.com/"
  }, async (url, options) => {
    captured.push({ url, options, payload: JSON.parse(options.body) });
    return { ok: true, status: 200, json: async () => ({ id: "resend-message-id" }) };
  }, event => deliveryEvents.push(event));

  await sender({ to: "player@example.com", purpose: "welcome", username: "player" });
  await sender({ to: "player@example.com", code: "1234", purpose: "reset-password" });
  assert.equal(sender.configured, true);
  assert.equal(captured[0].url, "https://api.resend.com/emails");
  assert.equal(captured[0].options.headers.Authorization, "Bearer test-provider-key");
  assert.equal(captured[0].payload.from, "BoardCalls <no-reply@boardcalls.com>");
  assert.deepEqual(captured[0].payload.to, ["player@example.com"]);
  assert.equal(captured[0].payload.subject, "Welcome to BoardCalls");
  assert.match(captured[0].payload.html, /href="https:\/\/boardcalls\.com"/);
  assert.match(captured[0].payload.text, /Open BoardCalls: https:\/\/boardcalls\.com/);
  assert.equal(captured[1].payload.subject, "Your BoardCalls password reset code");
  assert.match(captured[1].payload.html, /1234/);
  assert.equal(deliveryEvents.filter(event => event.event === "email.provider-request").length, 2);
  assert.equal(deliveryEvents.filter(event => event.event === "email.provider-response" && event.accepted).length, 2);
  assert.ok(deliveryEvents.every(event => !Object.hasOwn(event, "to")));
  assert.doesNotMatch(JSON.stringify(deliveryEvents), /player@example\.com|1234|test-provider-key/);
});

test("welcome links use a safe APP_URL and keep BoardCalls sender branding", async () => {
  const captured = [];
  const sender = createEmailSender({
    EMAIL_PROVIDER_API_KEY: "test-provider-key",
    EMAIL_FROM_NAME: "Green Gambit",
    EMAIL_FROM_ADDRESS: "no-reply@boardcalls.com",
    APP_URL: "javascript:alert(1)"
  }, async (_url, options) => {
    captured.push(JSON.parse(options.body));
    return { ok: true, status: 200 };
  });
  await sender({ to: "player@example.com", purpose: "welcome", username: "player" });
  assert.equal(captured[0].from, "BoardCalls <no-reply@boardcalls.com>");
  assert.match(captured[0].html, /href="https:\/\/boardcalls\.com"/);
  assert.doesNotMatch(captured[0].html, /javascript:|Green Gambit/);
});

test("password reset and change messages use purpose-specific BoardCalls subjects", () => {
  const reset = buildBoardCallEmail({ code: "1234", purpose: "reset-password" });
  const change = buildBoardCallEmail({ code: "6543", purpose: "change-password" });
  assert.equal(reset.subject, "Your BoardCalls password reset code");
  assert.equal(change.subject, "Your BoardCalls password change code");
  assert.match(reset.html, /Password reset code/);
  assert.match(change.html, /Password change code/);
});

test("missing configuration fails instead of logging or mocking a code", async () => {
  const sender = createEmailSender({ NODE_ENV: "development" }, async () => ({ ok: true, status: 200 }));
  assert.equal(sender.configured, false);
  await assert.rejects(
    sender({ to: "player@example.com", code: "1234", purpose: "reset-password" }),
    error => error instanceof EmailDeliveryError && error.code === "EMAIL_NOT_CONFIGURED"
  );
});

test("provider rejection is returned as an email delivery error", async () => {
  const sender = createEmailSender({
    EMAIL_PROVIDER_API_KEY: "test-provider-key",
    EMAIL_FROM_ADDRESS: "no-reply@boardcalls.com"
  }, async () => ({ ok: false, status: 422 }));
  await assert.rejects(
    sender({ to: "player@example.com", code: "1234", purpose: "reset-password" }),
    error => error instanceof EmailDeliveryError && error.code === "EMAIL_PROVIDER_REJECTED"
  );
});

test("legacy sender configuration cannot reintroduce old branding", async () => {
  let payload;
  const sender = createEmailSender({
    RESEND_API_KEY: "test-provider-key",
    EMAIL_FROM: "Green Gambit <verify@boardcalls.com>"
  }, async (_url, options) => {
    payload = JSON.parse(options.body);
    return { ok: true, status: 200 };
  });
  await sender({ to: "player@example.com", code: "1234", purpose: "reset-password" });
  assert.equal(payload.from, "BoardCalls <verify@boardcalls.com>");
  assert.doesNotMatch(payload.subject + payload.html, /Green Gambit/);
});
