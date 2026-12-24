export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.SENDER_EMAIL || process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.SENDER_NAME || 'ElectroMart Orders';

  if (!apiKey || !senderEmail) {
    return res.status(500).json({
      error: 'Missing BREVO_API_KEY or SENDER_EMAIL in Vercel Environment Variables.'
    });
  }

  const { to, toName, subject, htmlContent, textContent } = req.body || {};
  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return res.status(400).json({ error: 'A valid recipient email (to) is required.' });
  }
  if (!subject || (!htmlContent && !textContent)) {
    return res.status(400).json({ error: 'subject and htmlContent or textContent are required.' });
  }

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': apiKey,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: to, ...(toName ? { name: toName } : {}) }],
        subject,
        ...(htmlContent ? { htmlContent } : {}),
        ...(textContent ? { textContent } : {})
      })
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      return res.status(response.status).json({
        error: data.message || `Brevo API returned HTTP ${response.status}`
      });
    }

    return res.status(200).json({ success: true, messageId: data.messageId || '' });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Failed to send email via Brevo.' });
  }
}
