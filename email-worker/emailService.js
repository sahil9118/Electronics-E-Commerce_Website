const { BrevoClient } = require('@getbrevo/brevo');

function createEmailService({ apiKey, senderEmail, senderName = 'ElectroMart Orders' }, client) {
  if (!apiKey || !senderEmail) throw new Error('Brevo API key and verified sender email are required');
  const brevo = client || new BrevoClient({ apiKey, timeoutInSeconds: 15, maxRetries: 0 });

  return {
    async send({ to, toName, subject, htmlContent, textContent, idempotencyKey, tags }) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to || '')) throw new Error('A valid recipient email is required');
      if (!subject || (!htmlContent && !textContent)) throw new Error('Email subject and content are required');
      const message = {
        sender: { email: senderEmail, name: senderName },
        to: [{ email: to, ...(toName ? { name: toName } : {}) }],
        subject,
        ...(htmlContent ? { htmlContent } : {}),
        ...(textContent ? { textContent } : {}),
        ...(idempotencyKey ? { headers: { idempotencyKey } } : {}),
        ...(tags?.length ? { tags } : {})
      };
      return brevo.transactionalEmails.sendTransacEmail(message);
    }
  };
}

module.exports = { createEmailService };
