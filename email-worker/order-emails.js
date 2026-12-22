const crypto = require('node:crypto');

// These are the statuses written by checkout, the admin panel, delivery, and returns.
const EVENT_STATUSES = new Set([
  'Order Placed', 'Stock Review', 'Order Confirmed', 'Processing', 'Shipped',
  'Out for Delivery', 'Delivered', 'Cancelled', 'Return Requested',
  'Returned', 'Refund Initiated', 'Refunded'
]);

function timestampMs(value) {
  if (!value) return NaN;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  return Date.parse(value);
}

function eventsForOrder(order, activationTime, includeDemo = false) {
  if (!order?.customerEmail || (order.isDemo && !includeDemo)) return [];
  const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  const events = [];
  let previousStatus;
  for (const [index, entry] of history.entries()) {
    const changed = entry?.status !== previousStatus;
    previousStatus = entry?.status;
    if (!changed) continue;
    if (!EVENT_STATUSES.has(entry?.status)) continue;
    const when = timestampMs(entry.timestamp || (entry.status === 'Order Placed' ? order.createdAt : null));
    if (!Number.isFinite(when) || when < activationTime) continue;
    // Firestore statusHistory is append-only. The index distinguishes a later
    // return to the same status, while remaining stable across listener restarts.
    events.push({ type: entry.status, at: new Date(when).toISOString(), index });
  }
  return events;
}

function jobId(orderId, event) {
  return crypto.createHash('sha256')
    .update(`${orderId}\0${event.index}\0${event.type}\0${event.at}`).digest('hex');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const money = (value) => `₹${Number(value || 0).toLocaleString('en-IN')}`;

function emailForOrder(order, type, storeUrl) {
  const orderId = String(order.orderId || order.id || '');
  const name = String(order.customerName || 'Customer').trim();
  const base = String(storeUrl).replace(/\/$/, '');
  const trackingUrl = `${base}/track-order.html?id=${encodeURIComponent(orderId)}`;
  const message = {
    'Order Placed': {
      subject: `We've received your ElectroMart order ${orderId}`,
      title: 'Your order has been placed',
      lead: 'Thank you for shopping with us. We have received your order and will update you when it is confirmed.'
    },
    'Stock Review': {
      subject: `An update on your ElectroMart order ${orderId}`,
      title: 'Your order is under review',
      lead: 'We have received your order and are reviewing product availability. We will update you when the review is complete.'
    },
    'Order Confirmed': {
      subject: `Your ElectroMart order ${orderId} is confirmed`,
      title: 'Your order is confirmed',
      lead: 'Great news! Your order has been confirmed and our team is preparing it for delivery.'
    },
    Processing: {
      subject: `Your ElectroMart order ${orderId} is being prepared`,
      title: 'We are preparing your order',
      lead: 'Our team is getting your order ready. We will let you know when it ships.'
    },
    Shipped: {
      subject: `Your ElectroMart order ${orderId} has shipped`,
      title: 'Your order is on its way',
      lead: 'Your order has shipped. You can follow its progress using the link below.'
    },
    'Out for Delivery': {
      subject: `Your ElectroMart order ${orderId} is out for delivery`,
      title: 'Your order is out for delivery',
      lead: 'Your order is out for delivery. Please keep your delivery verification code private until the package is handed to you.'
    },
    Delivered: {
      subject: `Your ElectroMart order ${orderId} has been delivered`,
      title: 'Your order has been delivered',
      lead: 'Your package has been delivered. We hope you enjoy your purchase. Thank you for choosing ElectroMart.'
    },
    Cancelled: {
      subject: `Your ElectroMart order ${orderId} has been cancelled`,
      title: 'Your order has been cancelled',
      lead: 'Your order has been cancelled. If you have questions about this order, please contact ElectroMart support.'
    },
    'Return Requested': {
      subject: `We received your return request for order ${orderId}`,
      title: 'Your return request has been received',
      lead: 'We have received your return request and will update you as it progresses.'
    },
    Returned: {
      subject: `Return update for ElectroMart order ${orderId}`,
      title: 'Your return has been recorded',
      lead: 'The return for this order has been recorded. We will update you if the refund status changes.'
    },
    'Refund Initiated': {
      subject: `Refund initiated for ElectroMart order ${orderId}`,
      title: 'Your refund has been initiated',
      lead: 'A refund has been initiated for this order. Processing time depends on your payment provider.'
    },
    Refunded: {
      subject: `Refund update for ElectroMart order ${orderId}`,
      title: 'Your order has been marked refunded',
      lead: 'This order has been marked refunded. The time for funds to appear in your account depends on your payment provider.'
    }
  }[type];
  if (!message) throw new Error('Unsupported order email status');
  const items = (Array.isArray(order.items) ? order.items : []).map((item) =>
    `<li style="padding:5px 0;">${escapeHtml(item.name || 'Product')} × ${Number(item.quantity || 0)}</li>`
  ).join('');
  const summary = order.totalAmount != null
    ? `<p style="margin:12px 0;"><strong>Order total:</strong> ${money(order.totalAmount)}</p>` : '';
  const canTrack = !['Cancelled', 'Return Requested', 'Returned', 'Refund Initiated', 'Refunded'].includes(type);
  const demoNotice = order.isDemo
    ? '<p style="padding:10px 12px;border-radius:8px;background:#fff7ed;color:#9a3412;"><strong>Test order:</strong> This is a demonstration checkout. No real payment was charged.</p>' : '';
  const htmlContent = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#172337;">
    <div style="max-width:600px;margin:24px auto;background:#fff;border:1px solid #dbe5f2;border-radius:14px;overflow:hidden;">
      <div style="padding:22px 28px;background:#0f172a;color:#fff;font-size:23px;font-weight:800;">Electro<span style="color:#38bdf8;">Mart</span></div>
      <div style="padding:28px;line-height:1.6;">
        <h1 style="font-size:23px;line-height:1.3;margin:0 0 18px;color:#0f172a;">${message.title}</h1>
        <p>Hi ${escapeHtml(name)},</p>${demoNotice}<p>${message.lead}</p>
        <p><strong>Order ID:</strong> ${escapeHtml(orderId)}</p>
        <p><strong>Status:</strong> ${escapeHtml(type)}</p>${summary}
        ${items ? `<p style="margin-bottom:4px;"><strong>Items</strong></p><ul style="padding-left:20px;margin-top:4px;">${items}</ul>` : ''}
        ${canTrack ? `<p style="margin:24px 0;"><a href="${escapeHtml(trackingUrl)}" style="display:inline-block;padding:11px 19px;border-radius:8px;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;">Track your order</a></p>` : ''}
        <p style="font-size:13px;color:#64748b;">If you need help, visit your ElectroMart account. This is an order update, not a payment request.</p>
      </div>
    </div></body></html>`;
  return { subject: `${order.isDemo ? '[TEST] ' : ''}${message.subject}`, htmlContent };
}

module.exports = { eventsForOrder, emailForOrder, timestampMs, jobId };
