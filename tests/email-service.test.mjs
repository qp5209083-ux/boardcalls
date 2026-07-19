import assert from "node:assert/strict";
import test from "node:test";
import { buildBoardCallEmail, createEmailSender, EmailDeliveryError } from "../email-service.mjs";

test("BoardCall password email is branded, responsive, and complete", () => {
  const email = buildBoardCallEmail({ code: "855944", purpose: "reset-password" });

  assert.equal(email.subject, "Your BoardCall password reset code");
  assert.match(email.text, /BoardCall/);
  assert.match(email.text, /855944/);
  assert.match(email.text, /expires in 10 minutes/);
  assert.match(email.text, /do not share this code with anyone/);
  assert.match(email.html, /<meta name="viewport"/);
  assert.match(email.html, />BoardCall</);
  assert.match(email.html, />Password reset code</);
  assert.match(email.html, />855944</);
  assert.match(email.html, /© BoardCall/);
  assert.doesNotMatch(email.html, /Green Gambit|Chess App|Test App|Demo App/);
});

test("configured sender posts the real email to Resend", async () => {
  let captured;
  const sender = createEmailSender({
    EMAIL_PROVIDER: "resend",
    EMAIL_PROVIDER_API_KEY: "test-provider-key",
    EMAIL_FROM_NAME: "BoardCall",
    EMAIL_FROM_ADDRESS: "no-reply@boardcalls.com"
  }, async (url, options) => {
    captured = { url, options };
    return { ok: true, status: 200 };
  });

  await sender({ to: "player@example.com", code: "123456", purpose: "reset-password" });
  const payload = JSON.parse(captured.options.body);
  assert.equal(captured.url, "https://api.resend.com/emails");
  assert.equal(captured.options.method, "POST");
  assert.equal(captured.options.headers.Authorization, "Bearer test-provider-key");
  assert.equal(payload.from, "BoardCall <no-reply@boardcalls.com>");
  assert.deepEqual(payload.to, ["player@example.com"]);
  assert.equal(payload.subject, "Your BoardCall password reset code");
  assert.match(payload.html, /123456/);
});

test("password messages use the BoardCall reset subject", () => {
  const reset = buildBoardCallEmail({ code: "123456", purpose: "reset-password" });
  const change = buildBoardCallEmail({ code: "654321", purpose: "change-password" });
  assert.equal(reset.subject, "Your BoardCall password reset code");
  assert.equal(change.subject, "Your BoardCall password reset code");
  assert.match(reset.html, /Password reset code/);
  assert.match(change.html, /Password change code/);
});

test("missing configuration fails instead of logging or mocking a code", async () => {
  const sender = createEmailSender({ NODE_ENV: "development" }, async () => ({ ok: true, status: 200 }));
  await assert.rejects(
    sender({ to: "player@example.com", code: "123456", purpose: "reset-password" }),
    error => error instanceof EmailDeliveryError && error.code === "EMAIL_NOT_CONFIGURED"
  );
});

test("provider rejection is returned as an email delivery error", async () => {
  const sender = createEmailSender({
    EMAIL_PROVIDER_API_KEY: "test-provider-key",
    EMAIL_FROM_ADDRESS: "no-reply@boardcalls.com"
  }, async () => ({ ok: false, status: 422 }));

  await assert.rejects(
    sender({ to: "player@example.com", code: "123456", purpose: "reset-password" }),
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

  await sender({ to: "player@example.com", code: "123456", purpose: "reset-password" });
  assert.equal(payload.from, "BoardCall <verify@boardcalls.com>");
  assert.doesNotMatch(payload.subject + payload.html, /Green Gambit/);
});
