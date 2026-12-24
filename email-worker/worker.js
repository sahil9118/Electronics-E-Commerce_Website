const http = require('node:http');
require('dotenv').config({ quiet: true });
const admin = require('firebase-admin');
const { eventsForOrder, jobId } = require('./order-emails');
const { sendBrevoEmail } = require('./brevo');
const { sendSmtpEmail } = require('./smtp');

const senderEmail = process.env.SENDER_EMAIL || process.env.BREVO_SENDER_EMAIL;
const senderName = process.env.SENDER_NAME || process.env.BREVO_SENDER_NAME;
const required = ['EMAIL_START_AT', 'STORE_URL'];
if (!senderEmail) required.push('SENDER_EMAIL');
if (process.env.BREVO_SMTP_KEY) required.push('BREVO_SMTP_LOGIN');
else required.push('BREVO_API_KEY');
const missing = required.filter((key) => !process.env[key]);
if (missing.length) throw new Error(`Missing email worker settings: ${missing.join(', ')}`);
const activationTime = Date.parse(process.env.EMAIL_START_AT);
if (!Number.isFinite(activationTime)) throw new Error('EMAIL_START_AT must be an ISO timestamp');
if (!/^https:\/\//i.test(process.env.STORE_URL)) throw new Error('STORE_URL must use HTTPS');
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(senderEmail)) {
  throw new Error('SENDER_EMAIL must be a valid, verified sender address');
}

const credential = process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  ? admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON))
  : admin.credential.applicationDefault();
admin.initializeApp({ credential });
const db = admin.firestore();
const jobs = db.collection('emailJobs');
const includeDemo = process.env.SEND_DEMO_EMAILS === 'true';
let queueRunning = false;
let listenerReady = false;

async function enqueueForOrder(snapshot) {
  const order = { id: snapshot.id, ...snapshot.data() };
  const orderId = order.orderId || snapshot.id;
  for (const event of eventsForOrder(order, activationTime, includeDemo)) {
    const ref = jobs.doc(jobId(orderId, event));
    await db.runTransaction(async (transaction) => {
      if ((await transaction.get(ref)).exists) return;
      transaction.create(ref, {
        orderId, eventType: event.type, eventAt: event.at, eventIndex: event.index,
        to: order.customerEmail, state: 'pending', attempts: 0,
        createdAt: admin.firestore.FieldValue.serverTimestamp()
      });
    });
  }
}

async function claimJob(ref) {
  return db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists) return null;
    const job = snap.data();
    const now = Date.now();
    if (!['pending', 'retry', 'processing'].includes(job.state)) return null;
    if (job.state === 'processing' && Number(job.leaseUntil || 0) > now) return null;
    if (job.state === 'retry' && Number(job.nextAttemptAt || 0) > now) return null;
    transaction.update(ref, {
      state: 'processing', leaseUntil: now + 120000,
      attempts: Number(job.attempts || 0) + 1,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
    return { ...job, attempts: Number(job.attempts || 0) + 1 };
  });
}

async function processJob(ref) {
  const job = await claimJob(ref);
  if (!job) return;
  try {
    const orderSnap = await db.collection('orders').doc(job.orderId).get();
    if (!orderSnap.exists) throw new Error('Order no longer exists');
    const order = { id: orderSnap.id, ...orderSnap.data() };
    const config = {
      apiKey: process.env.BREVO_API_KEY,
      smtpKey: process.env.BREVO_SMTP_KEY,
      smtpLogin: process.env.BREVO_SMTP_LOGIN,
      senderEmail,
      senderName,
      storeUrl: process.env.STORE_URL
    };
    const sent = process.env.BREVO_SMTP_KEY
      ? await sendSmtpEmail(config, job, order, ref.id)
      : await sendBrevoEmail(config, job, order, ref.id);
    await ref.update({
      state: 'sent', providerMessageId: sent.messageId || '',
      sentAt: admin.firestore.FieldValue.serverTimestamp(),
      leaseUntil: admin.firestore.FieldValue.delete(),
      lastError: admin.firestore.FieldValue.delete()
    });
    console.log(`Sent ${job.eventType} email for ${job.orderId}`);
  } catch (error) {
    const permanent = (error.status >= 400 && error.status < 500 && error.status !== 429)
      || error.responseCode >= 500 || job.attempts >= 8;
    const delay = Math.min(3600000, 30000 * 2 ** Math.min(job.attempts - 1, 7));
    await ref.update({
      state: permanent ? 'failed' : 'retry',
      nextAttemptAt: permanent ? null : Date.now() + delay,
      leaseUntil: admin.firestore.FieldValue.delete(),
      lastError: error.status ? `Email provider returned ${error.status}`
        : error.responseCode ? `SMTP provider returned ${error.responseCode}` : 'Email service unavailable',
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
    console.error(`Email delivery ${permanent ? 'failed' : 'will retry'} for ${job.orderId}: ${error.status || error.responseCode || 'network error'}${error.responseCode === 535 ? ' (check BREVO_SMTP_LOGIN and BREVO_SMTP_KEY in .env)' : ''}`);
  }
}

async function processQueue() {
  if (queueRunning) return;
  queueRunning = true;
  try {
    const snap = await jobs.where('state', 'in', ['pending', 'retry', 'processing']).limit(100).get();
    for (const doc of snap.docs) await processJob(doc.ref);
  } catch (error) {
    console.error('Email queue scan failed:', error.code || error.message);
  } finally { queueRunning = false; }
}

const unsubscribe = db.collection('orders').onSnapshot((snap) => {
  listenerReady = true;
  for (const change of snap.docChanges()) {
    if (change.type === 'removed') continue;
    enqueueForOrder(change.doc).catch((error) => console.error('Email job creation failed:', error.code || error.message));
  }
}, (error) => console.error('Order listener failed:', error.code || error.message));

const timer = setInterval(processQueue, 10000);
processQueue();
const server = http.createServer((request, response) => {
  const health = request.method === 'GET' && request.url === '/health';
  response.writeHead(health ? (listenerReady ? 200 : 503) : 404, { 'content-type': 'text/plain' });
  response.end(health ? (listenerReady ? 'ok' : 'starting') : 'not found');
});
server.listen(Number(process.env.PORT || 8080), () => {
  const mode = process.env.BREVO_SMTP_KEY ? 'Brevo SMTP (smtp-relay.brevo.com:587)' : 'Brevo REST API';
  console.log(`ElectroMart email worker running | mode=${mode} | sender=${senderEmail}`);
});

function shutdown() {
  clearInterval(timer);
  unsubscribe();
  server.close();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
