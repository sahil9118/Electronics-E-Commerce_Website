import test from 'node:test';
import assert from 'node:assert/strict';
import { validateManagedAccount, createManagedAccount, changeManagedAccountStatus } from './managed-accounts.mjs';

const actor = { uid: 'owner', email: 'owner@example.com' };
const adminInput = { kind: 'admin', email: 'new@example.com', password: 'long-secret-123',
  name: 'New Admin', isActive: true, permissions: ['products'] };

function fakeServices() {
  const calls = [];
  const auth = {
    async createUser(value) { calls.push(['createUser', value]); return { uid: 'new-uid' }; },
    async setCustomUserClaims(uid, claims) { calls.push(['claims', uid, claims]); },
    async updateUser(uid, value) { calls.push(['updateUser', uid, value]); },
    async getUser(uid) { calls.push(['getUser', uid]); return { customClaims: { role: 'admin' } }; },
    async revokeRefreshTokens(uid) { calls.push(['revoke', uid]); }
  };
  const db = {
    collection(name) { return { doc(id) { return {
      id: id || 'audit-id', path: `${name}/${id || 'audit-id'}`,
      async get() { return { exists: true }; }
    }; } }; },
    batch() { return {
      create(ref, value) { calls.push(['create', ref.path, value]); },
      update(ref, value) { calls.push(['update', ref.path, value]); },
      async commit() { calls.push(['commit']); }
    }; }
  };
  return { auth, db, calls };
}

test('validates managed account inputs and never returns a plain-text password in a profile', () => {
  assert.throws(() => validateManagedAccount({ ...adminInput, password: 'short' }), /12 to 128/);
  assert.throws(() => validateManagedAccount({ ...adminInput, permissions: ['super_admin'] }), /permissions/);
  assert.throws(() => validateManagedAccount({ ...adminInput, kind: 'franchise', mobile: '123' }), /mobile/);
  assert.equal(validateManagedAccount(adminInput).email, 'new@example.com');
});

test('creates an initially disabled Admin, saves its role, then enables login', async () => {
  const { auth, db, calls } = fakeServices();
  await createManagedAccount(auth, db, actor, adminInput, () => 'now');
  assert.deepEqual(calls[0], ['createUser', { email: 'new@example.com', password: 'long-secret-123',
    displayName: 'New Admin', disabled: true }]);
  assert.deepEqual(calls[1], ['claims', 'new-uid', { admin: true, role: 'admin', permissions: ['products'] }]);
  const profile = calls.find((item) => item[0] === 'create' && item[1] === 'admins/new-uid')[2];
  assert.equal(profile.password, undefined);
  assert.equal(profile.isActive, true);
  assert.ok(calls.findIndex((item) => item[0] === 'commit') < calls.findIndex((item) => item[0] === 'updateUser'));
});

test('suspension disables login and revokes refresh tokens before saving status', async () => {
  const { auth, db, calls } = fakeServices();
  await changeManagedAccountStatus(auth, db, actor,
    { kind: 'admin', uid: 'new-uid', status: 'suspended' }, () => 'now');
  assert.ok(calls.findIndex((item) => item[0] === 'updateUser') < calls.findIndex((item) => item[0] === 'commit'));
  assert.ok(calls.some((item) => item[0] === 'revoke'));
  assert.equal(calls.find((item) => item[0] === 'update' && item[1] === 'admins/new-uid')[2].isActive, false);
  assert.equal(calls.some((item) => item[0] === 'delete'), false);
});
