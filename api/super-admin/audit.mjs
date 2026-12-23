import { getSuperAdminDatabase, requireSuperAdmin, respondError, methodNotAllowed } from '../../server/super-admin-core.mjs';

export default {
  async fetch(request) {
    if (request.method !== 'GET') return methodNotAllowed(['GET']);
    try {
      await requireSuperAdmin(request);
      const snap = await getSuperAdminDatabase().collection('superAdminAudit')
        .orderBy('timestamp', 'desc').limit(100).get();
      return Response.json({ events: snap.docs.map((doc) => {
        const row = doc.data();
        return { id: doc.id, actor: row.actorEmail || row.actorUid,
          action: row.action, productId: row.productId,
          productName: row.productName || '', timestamp: row.timestamp?.toDate?.()?.toISOString() || '' };
      }) }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) { return respondError(error); }
  }
};
