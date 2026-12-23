import admin from 'firebase-admin';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const email = process.argv[2];
const apply = process.argv.includes('--apply');
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: node scripts/promoteSuperAdmin.mjs user@example.com [--apply]');
  process.exit(1);
}

const key = JSON.parse(await readFile(path.resolve('serviceAccountKey.json'), 'utf8'));
if (key.project_id !== 'electronics-ecommerce-c05da') throw new Error('Wrong Firebase project.');
admin.initializeApp({ credential: admin.credential.cert(key) });
const account = await admin.auth().getUserByEmail(email);
const previousClaims = account.customClaims || {};
console.log(`Account found in ${key.project_id}: ${account.email}`);
console.log(`Existing admin claim: ${previousClaims.admin === true ? 'yes' : 'no'}`);
console.log(`Existing role: ${previousClaims.role || 'none'}`);
if (!apply) {
  console.log('Dry run only. Add --apply to grant super_admin while preserving other claims.');
  process.exit(0);
}
await admin.auth().setCustomUserClaims(account.uid, {
  ...previousClaims, admin: true, role: 'super_admin'
});
console.log('Super Admin claim granted. The user must sign out and back in to refresh their token.');
