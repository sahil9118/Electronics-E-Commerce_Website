import test from 'node:test';
import assert from 'node:assert/strict';
import { createOrder, OrderError } from './order-service.mjs';

function fakeStore(stock = [9, 7]) {
  const data = new Map([
    ['carts/customer-1', { items: [
      { productId: 'phone', quantity: 2 },
      { productId: 'headphones', quantity: 1 }
    ] }],
    ['addresses/home', { userId: 'customer-1', fullName: 'Customer', mobile: '1234567890', street: 'Main', city: 'Pune', state: 'MH', pincode: '411001' }],
    ['products/phone', { name: 'Phone', price: 1000, stock: stock[0] }],
    ['products/headphones', { name: 'Headphones', price: 500, stock: stock[1] }]
  ]);
  let nextId = 0;
  const db = {
    collection(name) {
      return { doc(id) { return { path: `${name}/${id || ++nextId}` }; } };
    },
    async runTransaction(fn) {
      const changes = [];
      const tx = {
        async get(ref) {
          const value = data.get(ref.path);
          return { exists: value !== undefined, data: () => value };
        },
        create(ref, value) { changes.push(() => data.set(ref.path, value)); },
        set(ref, value) { changes.push(() => data.set(ref.path, value)); },
        update(ref, value) {
          changes.push(() => {
            const current = data.get(ref.path);
            data.set(ref.path, {
              ...current,
              stock: current.stock + (value.stock?.increment || 0)
            });
          });
        }
      };
      const result = await fn(tx);
      changes.forEach((change) => change());
      return result;
    }
  };
  const FieldValue = { serverTimestamp: () => 'timestamp', increment: (value) => ({ increment: value }) };
  return { db, data, FieldValue };
}

const identity = { uid: 'customer-1', email: 'customer@example.com' };
const payload = { addressId: 'home', expectedTotal: 2500, idempotencyKey: 'test-attempt-001', paymentMethod: 'RAZORPAY', paymentStatus: 'Paid' };

test('deducts each product once and returns the same order on retry', async () => {
  const { db, data, FieldValue } = fakeStore();
  const first = await createOrder(db, FieldValue, identity, payload);
  assert.match(first.orderId, /^ORD-/);
  assert.equal(data.get('products/phone').stock, 7);
  assert.equal(data.get('products/headphones').stock, 6);
  assert.equal(data.get(`orders/${first.orderId}`).customerEmail, identity.email);
  assert.equal(data.get(`orders/${first.orderId}`).isDemo, true);
  const retry = await createOrder(db, FieldValue, identity, payload);
  assert.deepEqual(retry, { orderId: first.orderId, alreadyProcessed: true });
  assert.equal(data.get('products/phone').stock, 7);
});

test('rejects insufficient stock without creating an order or changing stock', async () => {
  const { db, data, FieldValue } = fakeStore([1, 7]);
  await assert.rejects(() => createOrder(db, FieldValue, identity, payload),
    (error) => error instanceof OrderError && error.message === 'Insufficient stock available.');
  assert.equal(data.get('products/phone').stock, 1);
  assert.equal([...data.keys()].some((key) => key.startsWith('orders/')), false);
});

test('rejects a delivery address owned by another account', async () => {
  const { db, data, FieldValue } = fakeStore();
  data.set('addresses/home', { userId: 'someone-else' });
  await assert.rejects(() => createOrder(db, FieldValue, identity, payload),
    (error) => error instanceof OrderError && error.status === 403);
});

test('accepts every checkout payment option with the expected demo and COD status', async () => {
  const methods = ['RAZORPAY', 'UPI', 'QR', 'CREDIT_CARD', 'DEBIT_CARD',
    'NETBANKING', 'WALLET', 'EMI', 'COD'];
  for (const method of methods) {
    const { db, data, FieldValue } = fakeStore();
    const result = await createOrder(db, FieldValue, identity, {
      ...payload, paymentMethod: method
    });
    const order = data.get(`orders/${result.orderId}`);
    assert.equal(order.paymentMethod, method);
    assert.equal(order.isDemo, method !== 'COD');
    assert.equal(order.paymentStatus, method === 'COD' ? 'Pending' : 'Paid');
    assert.equal(data.get('products/phone').stock, 7);
  }
});
