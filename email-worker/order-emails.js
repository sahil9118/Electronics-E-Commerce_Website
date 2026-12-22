const EVENT_STATUSES = ['Order Placed', 'Order Confirmed', 'Delivered'];

function timestampMs(value) {
  if (!value) return NaN;
  if (typeof value.toMillis === 'function') return value.toMillis();
  if (typeof value.seconds === 'number') return value.seconds * 1000;
  return Date.parse(value);
}

function eventsForOrder(order, activationTime, includeDemo = false) {
  if (!order?.customerEmail || (order.isDemo && !includeDemo)) return [];
  const seen = new Set();
  const history = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  const events = [];
  for (const entry of history) {
    if (!EVENT_STATUSES.includes(entry.status) || seen.has(entry.status)) continue;
    const when = timestampMs(entry.timestamp || (entry.status === 'Order Placed' ? order.createdAt : null));
    if (!Number.isFinite(when) || when < activationTime) continue;
    seen.add(entry.status);
    events.push({ type: entry.status, at: new Date(when).toISOString() });
  }
  return events;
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
    'Order Confirmed': {
      subject: `Your ElectroMart order ${orderId} is confirmed`,
      title: 'Your order is confirmed',
      lead: 'Great news! Your order has been confirmed and our team is preparing it for delivery.'
    },
    Delivered: {
      subject: `Your ElectroMart order ${orderId} has been delivered`,
      title: 'Your order has been delivered',
      lead: 'Your package has been delivered. We hope you enjoy your purchase. Thank you for choosing ElectroMart.'
    }
  }[type];
  if (!message) throw new Error('Unsupported order email status');
  const items = (Array.isArray(order.items) ? order.items : []).map((item) =>
    `<li style="padding:5px 0;">${escapeHtml(item.name || 'Product')} × ${Number(item.quantity || 0)}</li>`
  ).join('');
  const summary = type === 'Order Placed' && order.totalAmount != null
    ? `<p style="margin:12px 0;"><strong>Order total:</strong> ${money(order.totalAmount)}</p>` : '';
  const demoNotice = order.isDemo
    ? '<p style="padding:10px 12px;border-radius:8px;background:#fff7ed;color:#9a3412;"><strong>Test order:</strong> This is a demonstration checkout. No real payment was charged.</p>' : '';
  const htmlContent = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Arial,sans-serif;color:#172337;">
    <div style="max-width:600px;margin:24px auto;background:#fff;border:1px solid #dbe5f2;border-radius:14px;overflow:hidden;">
      <div style="padding:22px 28px;background:#0f172a;color:#fff;font-size:23px;font-weight:800;">Electro<span style="color:#38bdf8;">Mart</span></div>
      <div style="padding:28px;line-height:1.6;">
        <h1 style="font-size:23px;line-height:1.3;margin:0 0 18px;color:#0f172a;">${message.title}</h1>
        <p>Hi ${escapeHtml(name)},</p>${demoNotice}<p>${message.lead}</p>
        <p><strong>Order ID:</strong> ${escapeHtml(orderId)}</p>${summary}
        ${items ? `<p style="margin-bottom:4px;"><strong>Items</strong></p><ul style="padding-left:20px;margin-top:4px;">${items}</ul>` : ''}
        <p style="margin:24px 0;"><a href="${escapeHtml(trackingUrl)}" style="display:inline-block;padding:11px 19px;border-radius:8px;background:#2563eb;color:#fff;text-decoration:none;font-weight:700;">Track your order</a></p>
        <p style="font-size:13px;color:#64748b;">If you need help, visit your ElectroMart account. This is an order update, not a payment request.</p>
      </div>
    </div></body></html>`;
  return { subject: `${order.isDemo ? '[TEST] ' : ''}${message.subject}`, htmlContent };
}

module.exports = { eventsForOrder, emailForOrder, timestampMs };
