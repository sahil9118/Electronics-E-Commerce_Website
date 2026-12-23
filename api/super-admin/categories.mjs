import { getSuperAdminDatabase, requireSuperAdmin, respondError, methodNotAllowed } from '../../server/super-admin-core.mjs';

export default {
  async fetch(request) {
    if (request.method !== 'GET') return methodNotAllowed(['GET']);
    try {
      await requireSuperAdmin(request);
      const snap = await getSuperAdminDatabase().collection('categories').limit(200).get();
      const categories = [...new Set(snap.docs.map((doc) => String(doc.data().name || '').trim()).filter(Boolean))].sort();
      return Response.json({ categories }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) { return respondError(error); }
  }
};
