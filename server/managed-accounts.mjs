import crypto from 'node:crypto';
import { SuperAdminError } from './super-admin-core.mjs';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const allowedPermissions = new Set(['products', 'orders', 'customers', 'inventory', 'coupons', 'reviews', 'reports']);
const clean = (value, label, max = 160) => {
  const text = String(value || '').trim();
  if (!text || text.length > max || /[<>]/.test(text)) throw new SuperAdminError(`Enter a valid ${label}.`);
  return text;
};

export function validateManagedAccount(input) {
  if (!input || !['admin', 'franchise'].includes(input.kind)) throw new SuperAdminError('Choose a valid account type.');
  const email = String(input.email || '').trim().toLowerCase();
  if (!emailPattern.test(email) || email.length > 254) throw new SuperAdminError('Enter a valid email address.');
  const password = String(input.password || '');
  if (password.length < 12 || password.length > 128) throw new SuperAdminError('Use a password with 12 to 128 characters.');
  if (input.kind === 'admin') {
    const permissions = Array.isArray(input.permissions) ? input.permissions : [];
    if (permissions.some((item) => !allowedPermissions.has(item))) throw new SuperAdminError('Invalid Admin permissions.');
    return { kind: 'admin', email, password, name: clean(input.name, 'Admin name'),
      isActive: input.isActive !== false, permissions: [...new Set(permissions)] };
  }
  const mobile = String(input.mobile || '').trim();
  if (!/^\d{10}$/.test(mobile)) throw new SuperAdminError('Enter a valid 10-digit mobile number.');
  const commissionPercent = Number(input.commissionPercent);
  if (!Number.isFinite(commissionPercent) || commissionPercent < 0 || commissionPercent > 100) {
    throw new SuperAdminError('Commission must be between 0 and 100.');
  }
  const status = String(input.status || 'inactive');
  if (!['active', 'inactive', 'suspended'].includes(status)) throw new SuperAdminError('Invalid franchise status.');
  return { kind: 'franchise', email, password, franchiseName: clean(input.franchiseName, 'franchise name'),
    ownerName: clean(input.ownerName, 'owner name'), mobile, address: clean(input.address, 'address', 500),
    commissionPercent, status };
}

export async function createManagedAccount(auth, db, actor, input, serverTimestamp) {
  const values = validateManagedAccount(input);
  const active = values.kind === 'admin' ? values.isActive : values.status === 'active';
  let created;
  try {
    // New accounts start disabled until their role and profile have both been saved.
    created = await auth.createUser({ email: values.email, password: values.password,
      displayName: values.kind === 'admin' ? values.name : values.ownerName, disabled: true });
    await auth.setCustomUserClaims(created.uid, values.kind === 'admin'
      ? { admin: true, role: 'admin', permissions: values.permissions } : { role: 'franchise' });
    const { password, kind, ...profile } = values;
    if (kind === 'franchise') profile.franchiseId = `FRN-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    const batch = db.batch();
    batch.create(db.collection(kind === 'admin' ? 'admins' : 'franchises').doc(created.uid), {
      ...profile, uid: created.uid, role: kind, createdAt: serverTimestamp()
    });
    batch.create(db.collection('activityLogs').doc(), { actorUid: actor.uid, actorEmail: actor.email || '',
      action: `${kind}_created`, targetId: created.uid, createdAt: serverTimestamp() });
    await batch.commit();
    if (active) await auth.updateUser(created.uid, { disabled: false });
    return { uid: created.uid, franchiseId: profile.franchiseId || null };
  } catch (error) {
    // A failed setup never leaves an enabled account behind.
    if (created) await auth.updateUser(created.uid, { disabled: true }).catch(() => {});
    if (error.code === 'auth/email-already-exists') throw new SuperAdminError('An account with this email already exists.', 409);
    if (error instanceof SuperAdminError) throw error;
    throw new SuperAdminError('Could not create the account. Check the server logs.', 500);
  }
}

export async function changeManagedAccountStatus(auth, db, actor, input, serverTimestamp) {
  const kind = input?.kind;
  const uid = String(input?.uid || '');
  const status = String(input?.status || '');
  if (!['admin', 'franchise'].includes(kind) || !/^[A-Za-z0-9_-]{1,128}$/.test(uid)) {
    throw new SuperAdminError('Invalid account.');
  }
  if (kind === 'admin' ? !['active', 'suspended', 'archived'].includes(status)
    : !['active', 'inactive', 'suspended', 'archived'].includes(status)) {
    throw new SuperAdminError('Invalid account status.');
  }
  if (uid === actor.uid) throw new SuperAdminError('You cannot change your own access.', 403);
  const ref = db.collection(kind === 'admin' ? 'admins' : 'franchises').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) throw new SuperAdminError('Account not found.', 404);
  const user = await auth.getUser(uid);
  if (user.customClaims?.role === 'super_admin') throw new SuperAdminError('Super Admin access cannot be changed here.', 403);
  const active = status === 'active';
  if (active) await auth.updateUser(uid, { disabled: false });
  else {
    await auth.updateUser(uid, { disabled: true });
    await auth.revokeRefreshTokens(uid);
  }
  const batch = db.batch();
  batch.update(ref, kind === 'admin'
    ? { isActive: active, isArchived: status === 'archived', updatedAt: serverTimestamp() }
    : { status, updatedAt: serverTimestamp() });
  batch.create(db.collection('activityLogs').doc(), { actorUid: actor.uid, actorEmail: actor.email || '',
    action: `${kind}_${status}`, targetId: uid, createdAt: serverTimestamp() });
  await batch.commit();
  return { uid, status };
}
