const crypto = require('node:crypto');
const { emailForOrder } = require('./order-emails');

function uuidForJob(id) {
  const bytes = Buffer.from(id.slice(0, 32), 'hex');
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

async function sendBrevoEmail(config, job, order, id, fetchImpl = fetch) {
  const content = emailForOrder(order, job.eventType, config.storeUrl);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', signal: controller.signal,
      headers: { 'api-key': config.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        sender: { email: config.senderEmail, name: config.senderName || 'ElectroMart Orders' },
        to: [{ email: job.to, name: order.customerName || 'Customer' }],
        subject: content.subject, htmlContent: content.htmlContent,
        headers: { idempotencyKey: uuidForJob(id) },
        tags: ['electromart', job.eventType.toLowerCase().replace(/\s+/g, '-')]
      })
    });
  } finally { clearTimeout(timeout); }
  if (!response.ok) {
    // Brevo reports a replay within its idempotency window as a 400. The
    // original request was accepted, so this job can be marked complete.
    if (response.status === 400) {
      const body = await response.json().catch(() => ({}));
      if (body.code === 'duplicate_parameter') return { messageId: '', duplicateAccepted: true };
    }
    const error = new Error(`Brevo HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

module.exports = { sendBrevoEmail, uuidForJob };
