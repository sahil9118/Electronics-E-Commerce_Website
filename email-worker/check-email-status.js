require('dotenv').config({ quiet: true });
const { BrevoClient } = require('@getbrevo/brevo');

async function main() {
  const messageId = process.argv[2];
  if (!messageId || !process.env.BREVO_API_KEY) {
    throw new Error('Usage: npm run email:status -- <Brevo message ID>');
  }
  const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY, timeoutInSeconds: 15, maxRetries: 0 });
  const report = await client.transactionalEmails.getEmailEventReport({ messageId, days: 2, limit: 100 });
  const events = report.events || [];
  if (!events.length) console.log('No delivery events reported yet.');
  for (const event of events) {
    console.log(`${event.date} ${event.event}${event.reason ? `: ${event.reason}` : ''}`);
  }
}

main().catch((error) => {
  console.error(`Could not check Brevo delivery status: ${error.statusCode || 'connection/configuration error'}`);
  process.exitCode = 1;
});
