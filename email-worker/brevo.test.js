const test = require('node:test');
const assert = require('node:assert/strict');
const { sendBrevoEmail } = require('./brevo');

test('sends an order update through the Brevo HTTP API with a stable idempotency key', async () => {
  const calls = [];
  const fetchMock = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 201, json: async () => ({ messageId: 'test-message-id' }) };
  };
  const config = { apiKey: 'test-key', senderEmail: 'orders@example.com', storeUrl: 'https://example.com' };
  const job = { to: 'buyer@example.com', eventType: 'Delivered' };
  const order = { orderId: 'ORD-123', customerName: 'Buyer', items: [] };
  const id = 'a'.repeat(64);
  assert.equal((await sendBrevoEmail(config, job, order, id, fetchMock)).messageId, 'test-message-id');
  assert.equal(calls[0].url, 'https://api.brevo.com/v3/smtp/email');
  assert.equal(calls[0].options.headers['api-key'], 'test-key');
  const body = JSON.parse(calls[0].options.body);
  assert.equal(body.sender.email, 'orders@example.com');
  assert.equal(body.to[0].email, 'buyer@example.com');
  assert.match(body.subject, /delivered/);
  assert.match(body.headers.idempotencyKey, /^[0-9a-f-]{36}$/);
});

test('reports provider rejection without leaking the key', async () => {
  await assert.rejects(() => sendBrevoEmail(
    { apiKey: 'private-key', senderEmail: 'orders@example.com', storeUrl: 'https://example.com' },
    { to: 'buyer@example.com', eventType: 'Order Placed' },
    { orderId: 'ORD-123' }, 'a'.repeat(64),
    async () => ({ ok: false, status: 403 })
  ), (error) => error.status === 403 && !error.message.includes('private-key'));
});

test('treats a Brevo idempotency replay as already accepted', async () => {
  const result = await sendBrevoEmail(
    { apiKey: 'test-key', senderEmail: 'orders@example.com', storeUrl: 'https://example.com' },
    { to: 'buyer@example.com', eventType: 'Cancelled' },
    { orderId: 'ORD-123' }, 'a'.repeat(64),
    async () => ({ ok: false, status: 400, json: async () => ({ code: 'duplicate_parameter' }) })
  );
  assert.equal(result.duplicateAccepted, true);
});
