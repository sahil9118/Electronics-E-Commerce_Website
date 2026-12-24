import { admin, getSuperAdminDatabase, requireSuperAdmin, readJson, respondError, methodNotAllowed } from '../../server/super-admin-core.mjs';
import { createManagedAccount, changeManagedAccountStatus } from '../../server/managed-accounts.mjs';

export default {
  async fetch(request) {
    if (!['POST', 'PATCH'].includes(request.method)) return methodNotAllowed(['POST', 'PATCH']);
    try {
      const actor = await requireSuperAdmin(request);
      const db = getSuperAdminDatabase();
      const input = await readJson(request);
      const result = request.method === 'POST'
        ? await createManagedAccount(admin.auth(), db, actor, input, admin.firestore.FieldValue.serverTimestamp)
        : await changeManagedAccountStatus(admin.auth(), db, actor, input, admin.firestore.FieldValue.serverTimestamp);
      return Response.json(result, { status: request.method === 'POST' ? 201 : 200 });
    } catch (error) { return respondError(error); }
  }
};
