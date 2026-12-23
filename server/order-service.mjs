import crypto from 'node:crypto';

export class OrderError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const PAYMENT_METHODS = new Set([
  'RAZORPAY', 'UPI', 'QR', 'CREDIT_CARD', 'DEBIT_CARD', 'NETBANKING', 'WALLET', 'EMI'
]);

export function calculateOrder(items, coupon) {
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const value = Number(coupon?.value || 0);
  if (coupon && (!Number.isFinite(value) || value < 0 || (coupon.type === 'percent' && value > 100))) {
    throw new OrderError('Coupon has an invalid value.');
  }
  const discount = !coupon ? 0 : coupon.type === 'percent'
    ? Math.round(subtotal * value / 100) : Math.min(subtotal, value);
  const shipping = subtotal >= 999 ? 0 : 99;
  const totalAmount = Math.max(0, subtotal - discount + shipping);
  if (totalAmount <= 0) throw new OrderError('Order total must be greater than zero.');
  return { subtotal, discount, shipping, totalAmount };
}

export async function createOrder(db, FieldValue, identity, payload) {
  const uid = identity?.uid;
  if (!uid) throw new OrderError('Please log in before placing an order.', 401);
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new OrderError('Invalid checkout request.');
  const { addressId, couponCode, expectedTotal, idempotencyKey } = payload;
  if (typeof addressId !== 'string' || !addressId.trim()) throw new OrderError('Select a delivery address.');
  if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_-]{8,100}$/.test(idempotencyKey)) {
    throw new OrderError('A valid checkout attempt is required.');
  }
  const isDemo = payload.paymentMethod !== 'COD';
  const paymentMethod = isDemo ? String(payload.paymentMethod || '') : 'COD';
  if (isDemo && !PAYMENT_METHODS.has(paymentMethod)) throw new OrderError('Invalid payment method.');
  const paymentStatus = !isDemo || payload.paymentStatus === 'Pending' ? 'Pending' : 'Paid';
  const totalFromBrowser = Number(expectedTotal);
  if (!Number.isFinite(totalFromBrowser) || totalFromBrowser <= 0) throw new OrderError('Invalid order total.');
  const code = String(couponCode || '').trim().toUpperCase();
  const attemptRef = db.collection('checkoutAttempts').doc(`${uid}_${idempotencyKey}`);
  const cartRef = db.collection('carts').doc(uid);
  const addressRef = db.collection('addresses').doc(addressId);

  return db.runTransaction(async (tx) => {
    const attemptSnap = await tx.get(attemptRef);
    if (attemptSnap.exists) return { orderId: attemptSnap.data().orderId, alreadyProcessed: true };
    const [cartSnap, addressSnap] = await Promise.all([tx.get(cartRef), tx.get(addressRef)]);
    const address = addressSnap.data();
    if (!address || address.userId !== uid) throw new OrderError('Delivery address does not belong to this account.', 403);
    const cartItems = cartSnap.data()?.items;
    if (!Array.isArray(cartItems) || !cartItems.length || cartItems.length > 30) {
      throw new OrderError('Your cart is empty or contains too many items.');
    }
    const ids = cartItems.map((item) => item.productId);
    if (ids.some((id) => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length) {
      throw new OrderError('Cart contains invalid or duplicate products.');
    }
    const productRefs = ids.map((id) => db.collection('products').doc(id));
    const productSnaps = await Promise.all(productRefs.map((ref) => tx.get(ref)));
    const items = productSnaps.map((snap, index) => {
      const product = snap.data();
      const quantity = Number(cartItems[index].quantity);
      if (!product || product.active === false || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        throw new OrderError('A cart item is unavailable or has an invalid quantity.');
      }
      if (Number(product.stock || 0) < quantity) throw new OrderError('Insufficient stock available.', 409);
      const regularPrice = Number(product.price);
      const salePrice = Number(product.discountPrice);
      const price = salePrice > 0 && salePrice < regularPrice ? salePrice : regularPrice;
      if (!Number.isFinite(price) || price <= 0) throw new OrderError('A product has an invalid price.');
      return {
        productId: ids[index], name: String(product.name || 'Product'), price,
        image: product.images?.[0] || product.image || '', quantity,
        stock: Number(product.stock || 0)
      };
    });
    let coupon = null;
    if (code) {
      const couponQuery = db.collection('coupons').where('code', '==', code).where('active', '==', true).limit(1);
      const couponSnap = await tx.get(couponQuery);
      if (couponSnap.empty) throw new OrderError('Coupon is invalid or inactive.');
      coupon = couponSnap.docs[0].data();
    }
    const totals = calculateOrder(items, coupon);
    if (Math.round(totalFromBrowser * 100) !== Math.round(totals.totalAmount * 100)) {
      throw new OrderError('Checkout total changed. Refresh the page and review the amount.', 409);
    }
    const orderId = `ORD-${Date.now()}-${crypto.randomBytes(5).toString('hex')}`;
    const nowIso = new Date().toISOString();
    const orderRef = db.collection('orders').doc(orderId);
    const otpRef = db.collection('deliveryOtps').doc(orderId);
    const notificationRef = db.collection('notifications').doc();
    const deliveryOtp = String(crypto.randomInt(1000, 10000));
    const txnRef = isDemo ? String(payload.txnRef || '').slice(0, 100) : '';
    const demoMeta = isDemo && payload.demoMeta && typeof payload.demoMeta === 'object' && !Array.isArray(payload.demoMeta)
      ? payload.demoMeta : {};
    const status = 'Order Placed';
    tx.create(orderRef, {
      orderId, userId: uid, customerName: address.fullName || 'Customer', customerEmail: identity.email || '',
      customerMobile: address.mobile || '', address, items, ...totals,
      status, trackingNumber: `ELM${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      courierName: 'ElectroMart Express',
      estimatedDelivery: new Date(Date.now() + 4 * 86400000).toISOString(),
      deliveryAgentName: '', deliveryAgentPhone: '',
      currentLocation: 'Order Received — Fulfillment Center',
      statusHistory: [{ status, timestamp: nowIso, location: 'Online Store', note: 'Order received and preparing for confirmation.' }],
      paymentMethod, paymentStatus, paymentId: txnRef, isDemo, demoMeta,
      stockDeducted: true, stockRestored: false,
      createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(otpRef, { userId: uid, code: deliveryOtp });
    productRefs.forEach((ref, index) => tx.update(ref, { stock: FieldValue.increment(-items[index].quantity) }));
    tx.set(cartRef, { items: [], updatedAt: FieldValue.serverTimestamp() });
    tx.create(attemptRef, { userId: uid, orderId, createdAt: FieldValue.serverTimestamp() });
    tx.create(notificationRef, {
      userId: uid, orderId, title: paymentStatus === 'Paid' ? 'Payment Successful' : 'Order Placed',
      message: `Your order ${orderId} has been placed.`, read: false,
      createdAt: FieldValue.serverTimestamp()
    });
    return { orderId };
  });
}
