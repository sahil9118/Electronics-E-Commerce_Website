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
  const items = (Array.isArray(order.items) ? order.items : []).map((item) => {
    const qty = Number(item.quantity || 0);
    const price = item.price != null ? money(item.price) : '';
    const lineTotal = item.price != null ? money(Number(item.price) * qty) : '';
    return `<tr>
      <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:14px;">${escapeHtml(item.name || 'Product')}</td>
      <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;color:#475569;font-size:14px;text-align:center;">${qty}</td>
      <td style="padding:10px 8px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-size:14px;text-align:right;">${lineTotal || price || '—'}</td>
    </tr>`;
  }).join('');
  const statusColor = {
    'Order Placed': '#2563eb',
    'Stock Review': '#d97706',
    'Order Confirmed': '#0284c7',
    Processing: '#4f46e5',
    Shipped: '#0891b2',
    'Out for Delivery': '#7c3aed',
    Delivered: '#16a34a',
    Cancelled: '#dc2626',
    'Return Requested': '#ea580c',
    Returned: '#64748b',
    'Refund Initiated': '#d97706',
    Refunded: '#0d9488'
  }[type] || '#2563eb';
  const paymentMethod = escapeHtml(order.paymentMethod || order.payment?.method || 'Not specified');
  const summary = order.totalAmount != null
    ? `<tr><td colspan="2" style="padding:12px 8px 4px;font-weight:700;color:#0f172a;font-size:15px;">Order total</td><td style="padding:12px 8px 4px;font-weight:800;color:#0f172a;font-size:16px;text-align:right;">${money(order.totalAmount)}</td></tr>`
    : '';
  const canTrack = !['Cancelled', 'Return Requested', 'Returned', 'Refund Initiated', 'Refunded'].includes(type);
  const demoNotice = order.isDemo
    ? '<p style="padding:10px 12px;border-radius:8px;background:#fff7ed;color:#9a3412;border:1px solid #fed7aa;font-size:13px;"><strong>Test order:</strong> This is a demonstration checkout. No real payment was charged.</p>' : '';
  const htmlContent = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>${escapeHtml(message.title)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#172337;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f1f5f9;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #dbe5f2;border-radius:14px;overflow:hidden;">
        <tr>
          <td style="padding:22px 28px;background:#0f172a;color:#ffffff;">
            <div style="font-size:24px;font-weight:800;letter-spacing:-0.3px;">Electro<span style="color:#38bdf8;">Mart</span></div>
            <div style="font-size:12px;color:#94a3b8;margin-top:2px;">Genuine Electronics &bull; Fast Delivery</div>
          </td>
        </tr>
        <tr>
          <td style="padding:28px;line-height:1.6;">
            <span style="display:inline-block;padding:4px 12px;border-radius:999px;background:${statusColor};color:#ffffff;font-size:12px;font-weight:700;letter-spacing:0.2px;margin-bottom:14px;">${escapeHtml(type)}</span>
            <h1 style="font-size:22px;line-height:1.3;margin:0 0 14px;color:#0f172a;">${escapeHtml(message.title)}</h1>
            <p style="margin:0 0 12px;">Hi ${escapeHtml(name)},</p>
            ${demoNotice}
            <p style="margin:0 0 20px;color:#334155;">${escapeHtml(message.lead)}</p>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px;margin-bottom:20px;">
              <tr>
                <td style="padding:4px 12px;font-size:13px;color:#64748b;">Order ID</td>
                <td style="padding:4px 12px;font-size:13px;color:#0f172a;font-weight:700;text-align:right;">${escapeHtml(orderId)}</td>
              </tr>
              <tr>
                <td style="padding:4px 12px;font-size:13px;color:#64748b;">Status</td>
                <td style="padding:4px 12px;font-size:13px;color:${statusColor};font-weight:700;text-align:right;">${escapeHtml(type)}</td>
              </tr>
              <tr>
                <td style="padding:4px 12px;font-size:13px;color:#64748b;">Payment Method</td>
                <td style="padding:4px 12px;font-size:13px;color:#0f172a;font-weight:600;text-align:right;">${paymentMethod}</td>
              </tr>
            </table>
            ${items ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;margin-bottom:18px;">
              <thead>
                <tr style="background:#f1f5f9;">
                  <th style="padding:8px;text-align:left;font-size:12px;color:#475569;text-transform:uppercase;letter-spacing:0.4px;">Product</th>
                  <th style="padding:8px;text-align:center;font-size:12px;color:#475569;text-transform:uppercase;letter-spacing:0.4px;">Qty</th>
                  <th style="padding:8px;text-align:right;font-size:12px;color:#475569;text-transform:uppercase;letter-spacing:0.4px;">Amount</th>
                </tr>
              </thead>
              <tbody>${items}${summary}</tbody>
            </table>` : (order.totalAmount != null ? `<p style="margin:12px 0;font-size:15px;"><strong>Order total:</strong> ${money(order.totalAmount)}</p>` : '')}
            ${canTrack ? `<p style="margin:24px 0;"><a href="${escapeHtml(trackingUrl)}" style="display:inline-block;padding:12px 22px;border-radius:8px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;">Track Your Order</a></p>` : ''}
            <p style="font-size:13px;color:#64748b;margin:20px 0 0;border-top:1px solid #e2e8f0;padding-top:16px;">If you have any questions, visit your ElectroMart account. This is an automated order update.</p>
          </td>
        </tr>
        <tr>
          <td style="padding:14px 28px;background:#f8fafc;color:#94a3b8;font-size:12px;text-align:center;">
            &copy; ${new Date().getFullYear()} ElectroMart. All rights reserved.
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  return { subject: `${order.isDemo ? '[TEST] ' : ''}${message.subject}`, htmlContent };
}

module.exports = { eventsForOrder, emailForOrder, timestampMs, jobId };
