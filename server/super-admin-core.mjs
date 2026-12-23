import admin from 'firebase-admin';

export class SuperAdminError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

let database;
export function getSuperAdminDatabase() {
  if (database) return database;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!raw) throw new SuperAdminError('Admin service is not configured.', 503);
  if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  database = admin.firestore();
  return database;
}

export async function requireSuperAdmin(request) {
  const match = /^Bearer (.+)$/.exec(request.headers.get('authorization') || '');
  if (!match) throw new SuperAdminError('Sign in to continue.', 401);
  getSuperAdminDatabase();
  let identity;
  try {
    identity = await admin.auth().verifyIdToken(match[1], true);
  } catch {
    throw new SuperAdminError('Your session expired. Sign in again.', 401);
  }
  assertSuperAdminRole(identity);
  return identity;
}

export function assertSuperAdminRole(identity) {
  if (!identity) throw new SuperAdminError('Sign in to continue.', 401);
  if (identity.role !== 'super_admin') throw new SuperAdminError('Super Admin access required.', 403);
}

export async function readJson(request, maxBytes = 65536) {
  const raw = await request.text();
  if (Buffer.byteLength(raw) > maxBytes) throw new SuperAdminError('Request is too large.', 413);
  try { return JSON.parse(raw); }
  catch { throw new SuperAdminError('Invalid request data.'); }
}

export function respondError(error) {
  if (error instanceof SuperAdminError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  console.error('Super Admin API failed:', error.code || error.name || 'unknown');
  return Response.json({ error: 'Request failed. Please retry.' }, { status: 500 });
}

export function methodNotAllowed(allowed) {
  return Response.json({ error: 'Method not allowed.' }, {
    status: 405, headers: { Allow: allowed.join(', ') }
  });
}

export { admin };
