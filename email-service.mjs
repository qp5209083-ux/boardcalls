const SUBJECTS = {
  "verify-account": "Verify your BoardCall account",
  "reset-password": "Reset your BoardCall password",
  "change-password": "Confirm your BoardCall password change"
};

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" }[character]));
}

export function createEmailSender(environment = process.env) {
  const apiKey = environment.RESEND_API_KEY;
  const from = environment.EMAIL_FROM;
  const production = environment.NODE_ENV === "production";

  if (apiKey && from) {
    return async ({ to, code, purpose }) => {
      const subject = SUBJECTS[purpose] || "Your BoardCall verification code";
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [to],
          subject,
          text: `${subject}: ${code}. This code expires in 10 minutes.`,
          html: `<div style="font-family:system-ui,sans-serif;max-width:520px"><h1 style="color:#0a6f4f">BoardCall</h1><p>${escapeHTML(subject)}</p><p style="font-size:32px;font-weight:800;letter-spacing:8px">${escapeHTML(code)}</p><p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p></div>`
        })
      });
      if (!response.ok) {
        const error = new Error(`Email provider rejected the request (${response.status}).`);
        error.status = 503;
        error.code = "EMAIL_UNAVAILABLE";
        throw error;
      }
    };
  }

  if (!production) {
    return async ({ to, code, purpose }) => {
      console.info(`[BoardCall development email] ${purpose} for ${to}: ${code}`);
    };
  }

  return async () => {
    const error = new Error("Email delivery is not configured.");
    error.status = 503;
    throw error;
  };
}
