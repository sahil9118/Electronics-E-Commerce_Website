const nodemailer = require('nodemailer');
const { emailForOrder } = require('./order-emails');
const { uuidForJob } = require('./brevo');

function smtpTransport(config) {
  return nodemailer.createTransport({
    host: 'smtp-relay.brevo.com', port: 587, secure: false, requireTLS: true,
    auth: { user: config.smtpLogin, pass: config.smtpKey },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 15000
  });
}

async function sendSmtpEmail(config, job, order, id, transport = smtpTransport(config)) {
  const content = emailForOrder(order, job.eventType, config.storeUrl);
  const result = await transport.sendMail({
    from: { name: config.senderName || 'ElectroMart Orders', address: config.senderEmail },
    to: { name: order.customerName || 'Customer', address: job.to },
    subject: content.subject,
    html: content.htmlContent,
    messageId: `<${uuidForJob(id)}@${config.senderEmail.split('@')[1]}>`,
    headers: { 'X-ElectroMart-Job': id }
  });
  return { messageId: result.messageId || '' };
}

module.exports = { sendSmtpEmail, smtpTransport };
