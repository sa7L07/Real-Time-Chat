// Sends emails through Brevo's HTTP API.
// An HTTP API is used instead of SMTP because Render's free plan blocks SMTP ports.
//
// Environment variables (set them on Render):
//   BREVO_API_KEY    API key from your Brevo account
//   EMAIL_FROM       a sender address you have verified in Brevo
//   EMAIL_FROM_NAME  optional display name (defaults to "Veyloq")

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

async function sendVerificationEmail(to, username, link) {
  const apiKey = process.env.BREVO_API_KEY;
  const fromEmail = process.env.EMAIL_FROM;

  if (!apiKey || !fromEmail) {
    throw new Error("Email is not configured (BREVO_API_KEY or EMAIL_FROM is missing)");
  }

  const safeName = escapeHtml(username);
  const safeLink = escapeHtml(link);

  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": apiKey
    },
    body: JSON.stringify({
      sender: {
        name: process.env.EMAIL_FROM_NAME || "Veyloq",
        email: fromEmail
      },
      to: [{ email: to }],
      subject: "Verify your Veyloq email",
      htmlContent: `
        <div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;color:#29263d">
          <h2 style="color:#624bc2">Welcome to Veyloq, ${safeName}</h2>
          <p>Please confirm your email address within 24 hours. Unverified accounts are deleted after that.</p>
          <p>
            <a href="${safeLink}"
               style="display:inline-block;padding:12px 20px;background:#7964d8;color:#ffffff;border-radius:10px;text-decoration:none;font-weight:bold">
              Verify my email
            </a>
          </p>
          <p style="font-size:12px;color:#9692a8">
            If the button doesn't work, copy this link into your browser:<br>${safeLink}
          </p>
          <p style="font-size:12px;color:#9692a8">If you didn't create a Veyloq account, you can ignore this email.</p>
        </div>`,
      textContent:
        `Welcome to Veyloq, ${username}.\n\n` +
        `Verify your email within 24 hours (unverified accounts are deleted after that):\n${link}\n\n` +
        `If you didn't create a Veyloq account, you can ignore this email.`
    })
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`Email provider error ${response.status}: ${detail.slice(0, 200)}`);
  }
}

module.exports = { sendVerificationEmail };