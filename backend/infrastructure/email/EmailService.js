const { sendBrevoApiEmail } = require("./smtpMailer");

class EmailService {
  static async sendEmail(
    recipientEmail,
    recipientName,
    subject,
    eventType,
    bodyHtml,
  ) {
    return sendBrevoApiEmail({
      toEmail: recipientEmail,
      toName: recipientName,
      subject,
      htmlContent: bodyHtml,
      eventType,
    });
  }

  static async sendAssignmentEmail(message) {
    return sendBrevoApiEmail(message);
  }
}

module.exports = EmailService;
