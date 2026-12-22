const test = require('node:test');
const assert = require('node:assert/strict');
const { eventsForOrder, emailForOrder } = require('./order-emails');

const order = {
  id: 'ORD-1', orderId: 'ORD-1', customerEmail: 'customer@example.com',
  customerName: '<Sahil>', items: [{ name: '<Phone>', quantity: 2 }], totalAmount: 1000,
  statusHistory: [
    { status: 'Order Placed', timestamp: '2026-12-22T10:00:00Z' },
    { status: 'Order Confirmed', timestamp: '2026-12-22T10:05:00Z' },
    { status: 'Delivered', timestamp: '2026-12-22T11:00:00Z' }
  ]
};

test('selects only events after activation and sends each status once', () => {
  const candidate = { ...order, statusHistory: [...order.statusHistory, order.statusHistory[1]] };
  assert.deepEqual(eventsForOrder(candidate, Date.parse('2026-12-22T10:02:00Z')).map((e) => e.type),
    ['Order Confirmed', 'Delivered']);
});

test('does not email demo orders without explicit opt-in', () => {
  assert.deepEqual(eventsForOrder({ ...order, isDemo: true }, 0), []);
  assert.equal(eventsForOrder({ ...order, isDemo: true }, 0, true).length, 3);
  assert.match(emailForOrder({ ...order, isDemo: true }, 'Order Placed', 'https://example.com').subject, /^\[TEST\]/);
});

test('uses the event wording and escapes customer data', () => {
  const placed = emailForOrder(order, 'Order Placed', 'https://example.com');
  const delivered = emailForOrder(order, 'Delivered', 'https://example.com');
  assert.match(placed.htmlContent, /&lt;Sahil&gt;/);
  assert.match(placed.htmlContent, /&lt;Phone&gt;/);
  assert.match(placed.htmlContent, /Order total/);
  assert.match(delivered.subject, /delivered/);
  assert.doesNotMatch(delivered.htmlContent, /Order total/);
});
