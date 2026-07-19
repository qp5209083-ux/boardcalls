const PASSWORD_EMAIL_CONTENT = {
  "reset-password": {
    subject: "Your BoardCall password reset code",
    title: "Password reset code",
    intro: "Use this 4-digit code to reset your BoardCall password:"
  },
  "change-password": {
    subject: "Your BoardCall password change code",
    title: "Password change code",
    intro: "Use this 4-digit code to change your BoardCall password:"
  }
};

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character]));
}

function safeHeader(value) {
  return String(value || "").replace(/[\r\n]/g, " ").trim();
}

function addressFromLegacy(value) {
  const source = safeHeader(value);
  const bracketed = /<([^<>]+)>/.exec(source);
  return safeHeader(bracketed?.[1] || source);
}

function appURLFromEnvironment(value) {
  try {
    const url = new URL(String(value || "https://boardcalls.com"));
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error();
    return url.toString().replace(/\/$/, "");
  } catch {
    return "https://boardcalls.com";
  }
}

function providerConfiguration(environment) {
  const provider = safeHeader(environment.EMAIL_PROVIDER || "resend").toLowerCase();
  const apiKey = safeHeader(environment.EMAIL_PROVIDER_API_KEY || environment.RESEND_API_KEY);
  const fromAddress = safeHeader(environment.EMAIL_FROM_ADDRESS || addressFromLegacy(environment.EMAIL_FROM));
  const configuredName = safeHeader(environment.EMAIL_FROM_NAME || "BoardCall");
  const fromName = configuredName.toLowerCase() === "boardcall" ? configuredName : "BoardCall";
  return {
    provider,
    apiKey,
    from: fromAddress ? `${fromName} <${fromAddress}>` : "",
    appURL: appURLFromEnvironment(environment.APP_URL)
  };
}

function emailFrame(content) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${content.title}</title>
  </head>
  <body style="margin:0;padding:0;background:#071d16;color:#13231e;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;background:#071d16;">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;">
            <tr>
              <td style="padding:28px 32px;background:#f4fbf7;border-bottom:1px solid #dcebe3;">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td style="width:42px;height:42px;border-radius:12px;background:#059669;color:#ffffff;text-align:center;font-weight:800;font-size:16px;line-height:42px;">BC</td>
                    <td style="padding-left:12px;color:#0b211a;font-size:24px;font-weight:800;letter-spacing:-0.5px;">BoardCall</td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr><td style="padding:38px 32px 32px;">${content.body}</td></tr>
            <tr>
              <td style="padding:20px 32px;background:#f7faf8;color:#73837d;text-align:center;font-size:13px;border-top:1px solid #e5eee9;">&copy; BoardCall</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export class EmailDeliveryError extends Error {
  constructor(message = "Email delivery is unavailable.", code = "EMAIL_UNAVAILABLE") {
    super(message);
    this.name = "EmailDeliveryError";
    this.status = 503;
    this.code = code;
  }
}

export function buildBoardCallEmail({ code, purpose, username, appURL = "https://boardcalls.com" }) {
  if (purpose === "welcome") {
    const playerName = String(username || "player").trim() || "player";
    const safeName = escapeHTML(playerName);
    const title = "Welcome to BoardCall";
    const body = `
      <h1 style="margin:0 0 14px;color:#0b211a;font-size:30px;line-height:1.2;">${title}</h1>
      <p style="margin:0 0 18px;color:#263d34;font-size:16px;line-height:1.65;">Hi ${safeName},</p>
      <p style="margin:0 0 18px;color:#4b6259;font-size:16px;line-height:1.65;">Welcome to BoardCall — where chess meets real connection.</p>
      <p style="margin:0 0 28px;color:#4b6259;font-size:16px;line-height:1.65;">You can now play online chess, challenge friends, use chat or Call Mode, practice against bots, review your games, and improve your skills.</p>
      <p style="margin:0 0 28px;color:#263d34;font-size:16px;line-height:1.65;font-weight:700;">Start your first match and make every move count.</p>
      <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 30px;"><tr><td style="border-radius:12px;background:#059669;"><a href="${escapeHTML(appURL)}" style="display:inline-block;padding:15px 24px;color:#ffffff;text-decoration:none;font-size:16px;font-weight:800;">Open BoardCall</a></td></tr></table>
      <p style="margin:0;color:#73837d;font-size:13px;line-height:1.6;">You received this email because you created a BoardCall account.</p>`;
    return {
      subject: title,
      text: `BoardCall\n\n${title}\n\nHi ${playerName},\n\nWelcome to BoardCall — where chess meets real connection.\n\nYou can now play online chess, challenge friends, use chat or Call Mode, practice against bots, review your games, and improve your skills.\n\nStart your first match and make every move count.\n\nOpen BoardCall: ${appURL}\n\nYou received this email because you created a BoardCall account.\n\n© BoardCall`,
      html: emailFrame({ title, body })
    };
  }

  const content = PASSWORD_EMAIL_CONTENT[purpose] || PASSWORD_EMAIL_CONTENT["reset-password"];
  const safeCode = escapeHTML(String(code || ""));
  const safeTitle = escapeHTML(content.title);
  const safeIntro = escapeHTML(content.intro);
  const body = `
    <h1 style="margin:0 0 14px;color:#0b211a;font-size:28px;line-height:1.2;">${safeTitle}</h1>
    <p style="margin:0 0 28px;color:#4b6259;font-size:16px;line-height:1.6;">${safeIntro}</p>
    <div style="margin:0 0 28px;padding:22px 16px;border:1px solid #bfe3d0;border-radius:14px;background:#f0fbf5;color:#08744e;text-align:center;font-size:40px;font-weight:800;letter-spacing:12px;line-height:1.2;">${safeCode}</div>
    <p style="margin:0 0 10px;color:#263d34;font-size:15px;line-height:1.6;"><strong>This code expires in 10 minutes.</strong></p>
    <p style="margin:0 0 10px;color:#263d34;font-size:15px;line-height:1.6;"><strong>Do not share this code with anyone.</strong></p>
    <p style="margin:0;color:#64776f;font-size:14px;line-height:1.6;">If you did not request this password ${purpose === "change-password" ? "change" : "reset"}, you can safely ignore this email.</p>`;
  return {
    subject: content.subject,
    text: `BoardCall\n\n${content.title}\n\n${content.intro}\n\n${code}\n\nThis code expires in 10 minutes.\n\nDo not share this code with anyone.\n\nIf you did not request this password ${purpose === "change-password" ? "change" : "reset"}, you can safely ignore this email.\n\n© BoardCall`,
    html: emailFrame({ title: safeTitle, body })
  };
}

export function createEmailSender(environment = process.env, fetcher = globalThis.fetch, logEmailEvent = () => {}) {
  const configuration = providerConfiguration(environment);
  const sender = async ({ to, code, purpose, username }) => {
    if (configuration.provider !== "resend") {
      throw new EmailDeliveryError("The configured email provider is not supported.", "EMAIL_PROVIDER_UNSUPPORTED");
    }
    if (!configuration.apiKey || !configuration.from) {
      throw new EmailDeliveryError("Email delivery is not configured.", "EMAIL_NOT_CONFIGURED");
    }
    if (typeof fetcher !== "function") throw new EmailDeliveryError();

    const email = buildBoardCallEmail({ code, purpose, username, appURL: configuration.appURL });
    let response;
    logEmailEvent({ event: "email.provider-request", provider: "resend", purpose, attempted: true });
    try {
      response = await fetcher("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${configuration.apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: configuration.from,
          to: [String(to)],
          subject: email.subject,
          text: email.text,
          html: email.html
        })
      });
    } catch {
      logEmailEvent({ event: "email.provider-response", provider: "resend", purpose, accepted: false, code: "EMAIL_NETWORK_FAILED" });
      throw new EmailDeliveryError();
    }
    if (!response.ok) {
      logEmailEvent({ event: "email.provider-response", provider: "resend", purpose, accepted: false, status: response.status, code: "EMAIL_PROVIDER_REJECTED" });
      throw new EmailDeliveryError(`Email provider rejected the request (${response.status}).`, "EMAIL_PROVIDER_REJECTED");
    }
    let providerResult = {};
    try {
      if (typeof response.json === "function") providerResult = await response.json();
    } catch {
      providerResult = {};
    }
    logEmailEvent({
      event: "email.provider-response",
      provider: "resend",
      purpose,
      accepted: true,
      status: response.status,
      messageIdPresent: Boolean(providerResult?.id)
    });
    return { accepted: true, provider: "resend", messageId: providerResult?.id || null };
  };
  sender.configured = Boolean(configuration.provider === "resend" && configuration.apiKey && configuration.from);
  return sender;
}
