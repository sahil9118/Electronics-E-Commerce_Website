require('dotenv').config({ quiet: true });
const { createEmailService } = require('./emailService');
const { smtpTransport } = require('./smtp');

async function main() {
  const senderEmail = process.env.SENDER_EMAIL || process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.SENDER_NAME || process.env.BREVO_SENDER_NAME || 'ElectroMart Orders';
  const recipient = process.argv[2] || process.env.TEST_EMAIL_TO || senderEmail;
  if (!senderEmail) {
    throw new Error('Set SENDER_EMAIL in email-worker/.env');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient || '')) {
    throw new Error('Provide a valid recipient email: node send-test-email.js you@example.com');
  }

  const testTime = new Date().toISOString();
  const subject = `ElectroMart test email ${testTime}`;
  const textContent = `This is a test of ElectroMart order email delivery sent at ${testTime}. No order was placed or changed.`;

  if (process.env.BREVO_SMTP_KEY) {
    if (!process.env.BREVO_SMTP_LOGIN) {
      throw new Error('Set BREVO_SMTP_LOGIN (from Brevo Dashboard -> SMTP & API -> SMTP tab) in email-worker/.env');
    }
    const transport = smtpTransport({
      smtpLogin: process.env.BREVO_SMTP_LOGIN,
      smtpKey: process.env.BREVO_SMTP_KEY
    });
    const result = await transport.sendMail({
      from: { name: senderName, address: senderEmail },
      to: recipient,
      subject,
      text: textContent
    });
    console.log(`Brevo SMTP accepted "${subject}" for ${recipient}. Message ID: ${result.messageId || 'not returned'}`);
    return;
  }

  if (!process.env.BREVO_API_KEY) {
    throw new Error('Set BREVO_SMTP_KEY + BREVO_SMTP_LOGIN (or BREVO_API_KEY) and SENDER_EMAIL in email-worker/.env');
  }
  const service = createEmailService({
    apiKey: process.env.BREVO_API_KEY,
    senderEmail,
    senderName
  });
  const result = await service.send({ to: recipient, subject, textContent });
  console.log(`Brevo API accepted "${subject}" for ${recipient}. Message ID: ${result.messageId || 'not returned'}`);
}

main().catch((error) => {
  if (error.responseCode === 535) {
    console.error('Test email failed: SMTP authentication failed (535). Check BREVO_SMTP_LOGIN (must end in @smtp-brevo.com) and BREVO_SMTP_KEY in email-worker/.env');
  } else {
    console.error(`Test email failed: ${error.statusCode || error.responseCode || error.message || 'connection/configuration error'}`);
  }
  process.exitCode = 1;
});
