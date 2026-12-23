const test = require('node:test');
const assert = require('node:assert/strict');
const { sendSmtpEmail, smtpTransport } = require('./smtp');

test('uses Brevo SMTP with TLS and separate login and key', () => {
  const transport = smtpTransport({ smtpLogin: 'login@smtp-brevo.com', smtpKey: 'test-key' });
  assert.equal(transport.options.host, 'smtp-relay.brevo.com');
  assert.equal(transport.options.port, 587);
  assert.equal(transport.options.requireTLS, true);
  assert.deepEqual(transport.options.auth, { user: 'login@smtp-brevo.com', pass: 'test-key' });
  transport.close();
});

test('sends the saved status to the order recipient with a stable message identifier', async () => {
  let sent;
  const transport = { sendMail: async (message) => { sent = message; return { messageId: message.messageId }; } };
  const config = { senderEmail: 'orders@example.com', senderName: 'ElectroMart', storeUrl: 'https://example.com' };
  const job = { to: 'buyer@example.com', eventType: 'Cancelled' };
  const order = { orderId: 'ORD-123', customerName: 'Buyer', items: [] };
  const id = 'a'.repeat(64);
  const result = await sendSmtpEmail(config, job, order, id, transport);
  assert.equal(sent.to.address, 'buyer@example.com');
  assert.equal(sent.from.address, 'orders@example.com');
  assert.match(sent.subject, /cancelled/);
  assert.match(sent.html, /Your order has been cancelled/);
  assert.equal(sent.headers['X-ElectroMart-Job'], id);
  assert.equal(result.messageId, sent.messageId);
});
