const crypto = require('node:crypto');
const { emailForOrder } = require('./order-emails');
const { createEmailService } = require('./emailService');

function uuidForJob(id) {
  const bytes = Buffer.from(id.slice(0, 32), 'hex');
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

async function sendBrevoEmail(config, job, order, id, client) {
  const content = emailForOrder(order, job.eventType, config.storeUrl);
  try {
    return await createEmailService(config, client).send({
      to: job.to,
      toName: order.customerName || 'Customer',
      subject: content.subject,
      htmlContent: content.htmlContent,
      idempotencyKey: uuidForJob(id),
      tags: ['electromart', job.eventType.toLowerCase().replace(/\s+/g, '-')]
    });
  } catch (error) {
    if (error.statusCode === 400 && error.body?.code === 'duplicate_parameter') {
      return { messageId: '', duplicateAccepted: true };
    }
    // Keep provider response details (which can contain request data) out of job logs.
    const safeError = new Error(`Brevo HTTP ${error.statusCode || 'request failed'}`);
    safeError.status = error.statusCode;
    throw safeError;
  }
}

module.exports = { sendBrevoEmail, uuidForJob };
