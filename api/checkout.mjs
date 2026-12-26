import admin from 'firebase-admin';
import { createOrder, OrderError } from '../server/order-service.mjs';

let database;
function parseServiceAccount(raw) {
  let cleaned = String(raw || '').trim();
  if ((cleaned.startsWith('"') && cleaned.endsWith('"')) || (cleaned.startsWith("'") && cleaned.endsWith("'"))) {
    cleaned = cleaned.slice(1, -1).trim();
  }
  try {
    return JSON.parse(cleaned);
  } catch (e1) {
    try {
      return JSON.parse(cleaned.replace(/\r?\n/g, '\\n'));
    } catch {
      const hint = `len=${cleaned.length}, starts="${cleaned.slice(0, 1)}", ends="${cleaned.slice(-1)}"`;
      throw new OrderError(`FIREBASE_SERVICE_ACCOUNT_JSON is invalid JSON (${hint}). Re-paste the complete serviceAccountKey.json in Vercel.`, 500);
    }
  }
}

function getDatabase() {
  if (database) return database;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new OrderError('Checkout is temporarily unavailable. Please try again later.', 503);
  const parsed = parseServiceAccount(raw);
  if (parsed.private_key) {
    parsed.private_key = String(parsed.private_key).replace(/\\n/g, '\n');
  }
  if (!admin.apps.length) {
    admin.initializeApp({ credential: admin.credential.cert(parsed) });
  }
  database = admin.firestore();
  return database;
}

async function placeOrder(request) {
  try {
    if (Number(request.headers.get('content-length') || 0) > 16384) {
      return Response.json({ error: 'Checkout request is too large.' }, { status: 413 });
    }
    const match = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '');
    if (!match) return Response.json({ error: 'Please log in before placing an order.' }, { status: 401 });
    const db = getDatabase();
    const identity = await admin.auth().verifyIdToken(match[1], true);
    const payload = await request.json();
    const result = await createOrder(db, admin.firestore.FieldValue, identity, payload);
    return Response.json(result, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof OrderError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    if (error.code?.startsWith('auth/')) {
      return Response.json({ error: 'Your session expired. Please sign in again.' }, { status: 401 });
    }
    console.error('Checkout API failed:', error.code || error.name || 'unknown', error.message || '');
    return Response.json({ error: `Could not save your order (${error.code || error.name || 'server_error'}). Please check Vercel logs or retry.` }, { status: 500 });
  }
}

export default {
  fetch(request) {
    if (request.method !== 'POST') {
      return Response.json({ error: 'Method not allowed.' }, {
        status: 405,
        headers: { Allow: 'POST' }
      });
    }
    return placeOrder(request);
  }
};
