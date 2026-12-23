import { getSuperAdminDatabase, requireSuperAdmin, readJson, respondError, methodNotAllowed, SuperAdminError } from '../../server/super-admin-core.mjs';
import { productForEditor, saveProduct, setProductStatus } from '../../server/super-admin-products.mjs';

export default {
  async fetch(request) {
    if (!['GET', 'PATCH'].includes(request.method)) return methodNotAllowed(['GET', 'PATCH']);
    try {
      const actor = await requireSuperAdmin(request);
      const db = getSuperAdminDatabase();
      const id = new URL(request.url).searchParams.get('id');
      if (!id || !/^[A-Za-z0-9_-]{1,150}$/.test(id)) throw new SuperAdminError('Invalid product ID.');
      if (request.method === 'GET') {
        const snap = await db.collection('products').doc(id).get();
        if (!snap.exists) throw new SuperAdminError('Product not found.', 404);
        return Response.json({ product: productForEditor(snap.id, snap.data()) }, {
          headers: { 'Cache-Control': 'no-store' }
        });
      }
      const payload = await readJson(request);
      const result = payload?.statusOnly === true
        ? await setProductStatus(db, actor, id, payload.status)
        : await saveProduct(db, actor, payload, id);
      return Response.json(result);
    } catch (error) { return respondError(error); }
  }
};
