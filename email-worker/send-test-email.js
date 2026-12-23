require('dotenv').config({ quiet: true });
const { createEmailService } = require('./emailService');

async function main() {
  const senderEmail = process.env.SENDER_EMAIL || process.env.BREVO_SENDER_EMAIL;
  const recipient = process.env.TEST_EMAIL_TO || senderEmail;
  if (!process.env.BREVO_API_KEY || !senderEmail) {
    throw new Error('Set BREVO_API_KEY and SENDER_EMAIL in the private email-worker/.env file');
  }
  const service = createEmailService({
    apiKey: process.env.BREVO_API_KEY,
    senderEmail,
    senderName: process.env.SENDER_NAME || process.env.BREVO_SENDER_NAME
  });
  const testTime = new Date().toISOString();
  const subject = `ElectroMart test email ${testTime}`;
  const result = await service.send({
    to: recipient,
    subject,
    textContent: `This is a test of ElectroMart order email delivery sent at ${testTime}. No order was placed or changed.`
  });
  console.log(`Brevo accepted "${subject}" for ${recipient}. Message ID: ${result.messageId || 'not returned'}`);
}

main().catch((error) => {
  console.error(`Test email failed: ${error.statusCode || 'connection/configuration error'}`);
  process.exitCode = 1;
});
