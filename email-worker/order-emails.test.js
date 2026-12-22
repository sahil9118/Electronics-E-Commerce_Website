const test = require('node:test');
const assert = require('node:assert/strict');
const { eventsForOrder, emailForOrder, jobId } = require('./order-emails');

const order = {
  id: 'ORD-1', orderId: 'ORD-1', customerEmail: 'customer@example.com',
  customerName: '<Sahil>', items: [{ name: '<Phone>', quantity: 2 }], totalAmount: 1000,
  statusHistory: [
    { status: 'Order Placed', timestamp: '2026-12-22T10:00:00Z' },
    { status: 'Order Confirmed', timestamp: '2026-12-22T10:05:00Z' },
    { status: 'Delivered', timestamp: '2026-12-22T11:00:00Z' }
  ]
};

const statuses = [
  'Order Placed', 'Stock Review', 'Order Confirmed', 'Processing',
  'Shipped', 'Out for Delivery', 'Delivered', 'Cancelled',
  'Return Requested', 'Returned', 'Refund Initiated', 'Refunded'
];

test('selects only saved transitions after activation', () => {
  const candidate = { ...order, statusHistory: [...order.statusHistory, order.statusHistory[1]] };
  assert.deepEqual(eventsForOrder(candidate, Date.parse('2026-12-22T10:02:00Z')).map((e) => e.type),
    ['Order Confirmed', 'Delivered', 'Order Confirmed']);
  assert.deepEqual(eventsForOrder(candidate, Date.parse('2026-12-22T12:00:00Z')), []);
});

test('covers every status used by the storefront, admin, and delivery panels', () => {
  for (const status of statuses) {
    const candidate = { ...order, status, statusHistory: [{ status, timestamp: '2026-12-22T12:00:00Z' }] };
    assert.deepEqual(eventsForOrder(candidate, 0).map((e) => e.type), [status]);
    const email = emailForOrder(candidate, status, 'https://example.com');
    assert.match(email.subject, /ORD-1/);
    assert.match(email.htmlContent, new RegExp(status));
  }
});

test('suppresses repeated writes but sends a later return to the same status', () => {
  const candidate = { ...order, statusHistory: [
    { status: 'Order Placed', timestamp: '2026-12-22T10:00:00Z' },
    { status: 'Order Placed', timestamp: '2026-12-22T10:01:00Z' },
    { status: 'Order Confirmed', timestamp: '2026-12-22T10:02:00Z' },
    { status: 'Processing', timestamp: '2026-12-22T10:03:00Z' },
    { status: 'Order Confirmed', timestamp: '2026-12-22T10:04:00Z' }
  ] };
  assert.deepEqual(eventsForOrder(candidate, 0).map((e) => [e.type, e.index]), [
    ['Order Placed', 0], ['Order Confirmed', 2], ['Processing', 3], ['Order Confirmed', 4]
  ]);
  assert.deepEqual(eventsForOrder(candidate, 0), eventsForOrder(candidate, 0));
});

test('uses a stable queue key per order transition across repeated scans', () => {
  const candidate = { ...order, statusHistory: [
    { status: 'Order Placed', timestamp: '2026-12-22T10:00:00Z' },
    { status: 'Cancelled', timestamp: '2026-12-22T10:05:00Z' },
    { status: 'Order Placed', timestamp: '2026-12-22T10:10:00Z' }
  ] };
  const firstScan = eventsForOrder(candidate, 0).map((event) => jobId(candidate.orderId, event));
  const secondScan = eventsForOrder(candidate, 0).map((event) => jobId(candidate.orderId, event));
  assert.deepEqual(firstScan, secondScan);
  assert.equal(new Set(firstScan).size, 3);
  assert.notEqual(jobId('ORD-2', eventsForOrder(candidate, 0)[0]), firstScan[0]);
});

test('does not email demo orders without explicit opt-in', () => {
  assert.deepEqual(eventsForOrder({ ...order, isDemo: true }, 0), []);
  assert.equal(eventsForOrder({ ...order, isDemo: true }, 0, true).length, 3);
  assert.match(emailForOrder({ ...order, isDemo: true }, 'Order Placed', 'https://example.com').subject, /^\[TEST\]/);
});

test('uses the event wording and escapes customer data', () => {
  const placed = emailForOrder(order, 'Order Placed', 'https://example.com');
  const delivered = emailForOrder(order, 'Delivered', 'https://example.com');
  const cancelled = emailForOrder({ ...order, paymentStatus: 'Paid' }, 'Cancelled', 'https://example.com');
  assert.match(placed.htmlContent, /&lt;Sahil&gt;/);
  assert.match(placed.htmlContent, /&lt;Phone&gt;/);
  assert.match(placed.htmlContent, /Order total/);
  assert.match(delivered.subject, /delivered/);
  assert.match(delivered.htmlContent, /Order total/);
  assert.match(cancelled.subject, /cancelled/);
  assert.doesNotMatch(cancelled.htmlContent, /refund/i);
  assert.doesNotMatch(cancelled.htmlContent, /Track your order/);
});
