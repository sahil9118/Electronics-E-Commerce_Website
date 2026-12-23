import { getSuperAdminDatabase, requireSuperAdmin, readJson, respondError, methodNotAllowed } from '../../server/super-admin-core.mjs';
import { productForEditor, saveProduct } from '../../server/super-admin-products.mjs';

export default {
  async fetch(request) {
    if (!['GET', 'POST'].includes(request.method)) return methodNotAllowed(['GET', 'POST']);
    try {
      const actor = await requireSuperAdmin(request);
      const db = getSuperAdminDatabase();
      if (request.method === 'POST') {
        return Response.json(await saveProduct(db, actor, await readJson(request)), { status: 201 });
      }
      const snap = await db.collection('products').get();
      return Response.json({ products: snap.docs.map((doc) => productForEditor(doc.id, doc.data())) }, {
        headers: { 'Cache-Control': 'no-store' }
      });
    } catch (error) { return respondError(error); }
  }
};
