// Vercel Node handler. Only an authenticated Super Admin may send a test message.
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed.' });
  try {
    const { requireSuperAdmin } = await import('../server/super-admin-core.mjs');
    await requireSuperAdmin(new Request('http://localhost/api/send-email', { headers: req.headers }));
  } catch (error) {
    const status = error.status === 403 ? 403 : error.status === 503 ? 503 : 401;
    return res.status(status).json({ error: error.message || (status === 503 ? 'Admin service is not configured.' :
      status === 403 ? 'Super Admin access required.' : 'Sign in to continue.') });
  }

  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.SENDER_EMAIL || process.env.BREVO_SENDER_EMAIL;
  if (!apiKey || !senderEmail) return res.status(503).json({ error: 'Email service is not configured.' });
  const { to, subject, textContent } = req.body || {};
  if (typeof to !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 254 ||
      typeof subject !== 'string' || !subject.trim() || subject.length > 200 ||
      typeof textContent !== 'string' || !textContent.trim() || textContent.length > 10000) {
    return res.status(400).json({ error: 'Provide a valid recipient, subject, and plain-text message.' });
  }
  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { accept: 'application/json', 'api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        sender: { name: process.env.SENDER_NAME || 'ElectroMart Orders', email: senderEmail },
        to: [{ email: to }], subject: subject.trim(), textContent: textContent.trim()
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(502).json({
        error: data.message ? `Brevo (${response.status}): ${data.message}` : `Email provider rejected the message (${response.status}).`
      });
    }
    return res.status(200).json({ success: true, messageId: data.messageId || '' });
  } catch {
    return res.status(502).json({ error: 'Email service is temporarily unavailable.' });
  }
};
