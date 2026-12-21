const smtpTransporters = new Map();
let preferredSmtpPort = null;
const nodemailer = require("nodemailer");

const isConnectionFailure = (error) =>
  [
    "ECONNECTION",
    "ETIMEDOUT",
    "ECONNREFUSED",
    "ESOCKET",
    "EHOSTUNREACH",
    "ENETUNREACH",
  ].includes(error?.code) &&
  (!error?.command || error.command === "CONN");

async function sendBrevoApiEmail({
  toEmail,
  toName,
  subject,
  htmlContent,
  disableClickTracking = false,
}) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail =
    process.env.BREVO_SENDER_EMAIL || process.env.BREVO_FROM_EMAIL;
  const senderName =
    process.env.BREVO_SENDER_NAME ||
    process.env.EMAIL_FROM_NAME ||
    "Kaizen Sprint";

  if (!apiKey || !senderEmail) {
    if (
      process.env.SMTP_HOST &&
      process.env.SMTP_USER &&
      process.env.SMTP_PASS &&
      process.env.SMTP_FROM
    ) {
      try {
        return await sendSmtpEmail({ toEmail, toName, subject, htmlContent });
      } catch (error) {
        return {
          delivered: false,
          error: "Configured SMTP delivery failed.",
          errorCode: String(
            error?.code || error?.name || "SMTP_DELIVERY_ERROR",
          ).slice(0, 80),
          retryable: isConnectionFailure(error),
        };
      }
    }
    console.warn(
      "[Brevo API Warning] Email provider configuration is incomplete.",
    );
    return {
      delivered: false,
      error: "Email provider configuration is incomplete.",
      retryable: false,
    };
  }

  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        accept: "application/json",
        "api-key": apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [
          {
            email: toEmail,
            name: toName,
            ...(disableClickTracking
              ? { contactPixelTrackingConsent: false }
              : {}),
          },
        ],
        subject,
        htmlContent,
      }),
    });

    const data = await response.json().catch(() => ({}));
    if (response.ok) {
      return { delivered: true, messageId: data.messageId };
    } else {
      if (
        [400, 401, 403].includes(response.status) &&
        process.env.SMTP_HOST &&
        process.env.SMTP_USER &&
        process.env.SMTP_PASS &&
        process.env.SMTP_FROM
      ) {
        try {
          return await sendSmtpEmail({ toEmail, toName, subject, htmlContent });
        } catch (error) {
          return {
            delivered: false,
            error:
              "Brevo API rejected the message and configured SMTP delivery failed.",
            errorCode: String(
              error?.code || error?.name || "SMTP_DELIVERY_ERROR",
            ).slice(0, 80),
            retryable: isConnectionFailure(error),
          };
        }
      }
      const retryable = response.status === 429 || response.status >= 500;
      return {
        delivered: false,
        error: `Brevo API rejected the request (HTTP ${response.status}).`,
        errorCode: `BREVO_HTTP_${response.status}`,
        retryable,
      };
    }
  } catch (error) {
    return {
      delivered: false,
      error: "Brevo API request failed before a response was received.",
      errorCode: String(error?.code || "BREVO_NETWORK_ERROR").slice(0, 80),
      retryable: true,
    };
  }
}

async function sendSmtpEmail({ toEmail, toName, subject, htmlContent }) {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT) || 587;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM;
  if (!host || !user || !pass || !from)
    throw new Error("Brevo SMTP configuration is incomplete.");
  if (![465, 587, 2525].includes(port))
    throw new Error("Unsupported Brevo SMTP port.");
  const ports = [...new Set([preferredSmtpPort || port, port, 465, 587, 2525])];
  let lastError;
  for (const smtpPort of ports) {
    let transporter = smtpTransporters.get(smtpPort);
    if (!transporter) {
      transporter = nodemailer.createTransport({
        host,
        port: smtpPort,
        secure: smtpPort === 465,
        requireTLS: smtpPort !== 465,
        pool: true,
        maxConnections: 3,
        maxMessages: 100,
        connectionTimeout: 20_000,
        greetingTimeout: 20_000,
        socketTimeout: 45_000,
        auth: { user, pass },
      });
      smtpTransporters.set(smtpPort, transporter);
    }
    try {
      const result = await transporter.sendMail({
        from: process.env.EMAIL_FROM_NAME
          ? { name: process.env.EMAIL_FROM_NAME, address: from }
          : from,
        to: { name: toName || "", address: toEmail },
        subject,
        html: htmlContent,
      });
      preferredSmtpPort = smtpPort;
      return { delivered: true, messageId: result.messageId };
    } catch (error) {
      lastError = error;
      if (!isConnectionFailure(error)) throw error;
      transporter.close();
      smtpTransporters.delete(smtpPort);
    }
  }
  throw lastError || new Error("Brevo SMTP connection failed.");
}

async function sendEmployeeInvitation({ email, name, token, employeeId }) {
  const frontendUrl = String(
    process.env.FRONTEND_URL || "https://kaizensprint.onrender.com",
  ).replace(/\/$/, "");
  const activationUrl = `${frontendUrl}/activate-account?token=${encodeURIComponent(token)}`;
  const subject = "Activate your Kaizen Sprint employee account";
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; padding: 24px; background-color: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0;">
      <h2 style="color: #2563EB; margin-top: 0;">Welcome to Kaizen Sprint (Sprint Planner Group)!</h2>
      <p style="font-size: 14px; color: #1e293b;">Hello <strong>${name}</strong>,</p>
      <p style="font-size: 14px; color: #475569;">Your employee account has been created with Employee ID: <strong style="color: #2563EB;">${employeeId}</strong>.</p>
      <p style="font-size: 14px; color: #475569;">Please click the button below to activate your account and set your password:</p>
      <p style="margin: 24px 0;">
        <a href="${activationUrl}" style="background-color: #2563EB; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">Activate Employee Account</a>
      </p>
      <p style="font-size: 12px; color: #94a3b8; margin-top: 24px;">This activation link expires in 24 hours.</p>
    </div>
  `;

  return await sendBrevoApiEmail({
    toEmail: email,
    toName: name,
    subject,
    htmlContent,
  });
}

async function sendPasswordResetEmail({ email, name, token }) {
  const frontendUrl = String(
    process.env.FRONTEND_URL || "https://kaizensprint.onrender.com",
  ).replace(/\/$/, "");
  const resetUrl = `${frontendUrl}/reset-password?token=${encodeURIComponent(token)}`;
  const subject =
    "Password Reset Request — Kaizen Sprint (Sprint Planner Group)";
  const htmlContent = `
    <div style="font-family: Arial, sans-serif; padding: 24px; background-color: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0;">
      <h2 style="color: #2563EB; margin-top: 0;">Password Reset Request</h2>
      <p style="font-size: 14px; color: #1e293b;">Hello <strong>${name}</strong>,</p>
      <p style="font-size: 14px; color: #475569;">We received a request to reset your password from the <strong>Kaizen Sprint Planner Group</strong>. Click the button below to set a new password:</p>
      <p style="margin: 24px 0;">
        <a href="${resetUrl}" style="background-color: #2563EB; color: #ffffff; padding: 12px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block;">Reset Password</a>
      </p>
      <p style="font-size: 12px; color: #94a3b8; margin-top: 24px;">This password reset link expires in 1 hour and can only be used once.</p>
    </div>
  `;

  return await sendBrevoApiEmail({
    toEmail: email,
    toName: name,
    subject,
    htmlContent,
  });
}

module.exports = {
  sendBrevoApiEmail,
  sendEmployeeInvitation,
  sendPasswordResetEmail,
  sendSmtpEmail,
};
