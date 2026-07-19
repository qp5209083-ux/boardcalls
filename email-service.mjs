const EMAIL_CONTENT = {
  "verify-account": {
    subject: "Your BoardCall verification code",
    title: "Verification code",
    intro: "Enter this code in BoardCall to verify your account."
  },
  "reset-password": {
    subject: "Your BoardCall password reset code",
    title: "Password reset code",
    intro: "Enter this code in BoardCall to reset your password."
  },
  "change-password": {
    subject: "Your BoardCall password reset code",
    title: "Password change code",
    intro: "Enter this code in BoardCall to change your password."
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

function providerConfiguration(environment) {
  const provider = safeHeader(environment.EMAIL_PROVIDER || "resend").toLowerCase();
  const apiKey = safeHeader(environment.EMAIL_PROVIDER_API_KEY || environment.RESEND_API_KEY);
  const fromAddress = safeHeader(environment.EMAIL_FROM_ADDRESS || addressFromLegacy(environment.EMAIL_FROM));
  return { provider, apiKey, from: fromAddress ? `BoardCall <${fromAddress}>` : "" };
}

export class EmailDeliveryError extends Error {
  constructor(message = "Email delivery is unavailable.", code = "EMAIL_UNAVAILABLE") {
    super(message);
    this.name = "EmailDeliveryError";
    this.status = 503;
    this.code = code;
  }
}

export function buildBoardCallEmail({ code, purpose }) {
  const content = EMAIL_CONTENT[purpose] || EMAIL_CONTENT["verify-account"];
  const safeCode = escapeHTML(String(code || ""));
  const safeTitle = escapeHTML(content.title);
  const safeIntro = escapeHTML(content.intro);
  const text = `BoardCall\n\n${content.title}\n\n${content.intro}\n\n${code}\n\nThis code expires in 10 minutes.\n\nTo protect your account, do not share this code with anyone.\n\nIf you did not request this code, you can safely ignore this email.\n\n© BoardCall`;
  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${safeTitle}</title>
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
            <tr>
              <td style="padding:38px 32px 32px;">
                <h1 style="margin:0 0 14px;color:#0b211a;font-size:28px;line-height:1.2;">${safeTitle}</h1>
                <p style="margin:0 0 28px;color:#4b6259;font-size:16px;line-height:1.6;">${safeIntro}</p>
                <div style="margin:0 0 28px;padding:22px 16px;border:1px solid #bfe3d0;border-radius:14px;background:#f0fbf5;color:#08744e;text-align:center;font-size:36px;font-weight:800;letter-spacing:10px;line-height:1.2;">${safeCode}</div>
                <p style="margin:0 0 10px;color:#263d34;font-size:15px;line-height:1.6;"><strong>This code expires in 10 minutes.</strong></p>
                <p style="margin:0 0 10px;color:#263d34;font-size:15px;line-height:1.6;">To protect your account, <strong>do not share this code with anyone.</strong></p>
                <p style="margin:0;color:#64776f;font-size:14px;line-height:1.6;">If you did not request this code, you can safely ignore this email.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background:#f7faf8;color:#73837d;text-align:center;font-size:13px;border-top:1px solid #e5eee9;">© BoardCall</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  return { subject: content.subject, text, html };
}

export function createEmailSender(environment = process.env, fetcher = globalThis.fetch) {
  const configuration = providerConfiguration(environment);

  return async ({ to, code, purpose }) => {
    if (configuration.provider !== "resend") {
      throw new EmailDeliveryError("The configured email provider is not supported.", "EMAIL_PROVIDER_UNSUPPORTED");
    }
    if (!configuration.apiKey || !configuration.from) {
      throw new EmailDeliveryError("Email delivery is not configured.", "EMAIL_NOT_CONFIGURED");
    }
    if (typeof fetcher !== "function") {
      throw new EmailDeliveryError("Email delivery is unavailable.");
    }

    const email = buildBoardCallEmail({ code, purpose });
    let response;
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
      throw new EmailDeliveryError();
    }

    if (!response.ok) {
      throw new EmailDeliveryError(`Email provider rejected the request (${response.status}).`, "EMAIL_PROVIDER_REJECTED");
    }
  };
}
