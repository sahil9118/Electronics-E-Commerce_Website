const test = require('node:test');
const assert = require('node:assert/strict');
const { sendBrevoEmail } = require('./brevo');

const config = { apiKey: 'test-key', senderEmail: 'orders@example.com', storeUrl: 'https://example.com' };
const job = { to: 'buyer@example.com', eventType: 'Delivered' };
const order = { orderId: 'ORD-123', customerName: 'Buyer', items: [] };

test('sends an order update through the SDK with a stable idempotency key', async () => {
  const calls = [];
  const client = { transactionalEmails: { sendTransacEmail: async (message) => {
    calls.push(message);
    return { messageId: 'test-message-id' };
  } } };
  const id = 'a'.repeat(64);
  assert.equal((await sendBrevoEmail(config, job, order, id, client)).messageId, 'test-message-id');
  assert.equal(calls[0].sender.email, 'orders@example.com');
  assert.equal(calls[0].to[0].email, 'buyer@example.com');
  assert.match(calls[0].subject, /delivered/i);
  assert.match(calls[0].headers.idempotencyKey, /^[0-9a-f-]{36}$/);
  await sendBrevoEmail(config, job, order, id, client);
  assert.equal(calls[0].headers.idempotencyKey, calls[1].headers.idempotencyKey);
});

test('reports provider rejection without exposing a key or response body', async () => {
  const client = { transactionalEmails: { sendTransacEmail: async () => {
    const error = new Error('private-key');
    error.statusCode = 403;
    error.body = { message: 'private-key' };
    throw error;
  } } };
  await assert.rejects(() => sendBrevoEmail(
    { ...config, apiKey: 'private-key' }, job, order, 'b'.repeat(64), client
  ), (error) => error.status === 403 && !error.message.includes('private-key'));
});

test('treats a Brevo idempotency replay as already accepted', async () => {
  const client = { transactionalEmails: { sendTransacEmail: async () => {
    const error = new Error('already sent');
    error.statusCode = 400;
    error.body = { code: 'duplicate_parameter' };
    throw error;
  } } };
  assert.deepEqual(await sendBrevoEmail(config, job, order, 'c'.repeat(64), client), {
    messageId: '', duplicateAccepted: true
  });
});
