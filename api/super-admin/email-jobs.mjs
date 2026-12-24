import { admin, getSuperAdminDatabase, requireSuperAdmin, readJson, respondError, methodNotAllowed, SuperAdminError } from '../../server/super-admin-core.mjs';

const dateValue = (value) => value?.toDate?.().toISOString() || value || null;

export default {
  async fetch(request) {
    if (!['GET', 'PATCH'].includes(request.method)) return methodNotAllowed(['GET', 'PATCH']);
    try {
      await requireSuperAdmin(request);
      const db = getSuperAdminDatabase();
      if (request.method === 'PATCH') {
        const { id } = await readJson(request);
        if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw new SuperAdminError('Invalid email job ID.');
        const ref = db.collection('emailJobs').doc(id);
        await db.runTransaction(async (transaction) => {
          const snap = await transaction.get(ref);
          if (!snap.exists) throw new SuperAdminError('Email job not found.', 404);
          if (snap.data().state !== 'failed') throw new SuperAdminError('Only failed jobs can be retried.', 409);
          transaction.update(ref, { state: 'pending', attempts: 0,
            nextAttemptAt: admin.firestore.FieldValue.delete(),
            leaseUntil: admin.firestore.FieldValue.delete(),
            lastError: admin.firestore.FieldValue.delete(),
            updatedAt: admin.firestore.FieldValue.serverTimestamp() });
        });
        return Response.json({ id, state: 'pending' });
      }
      const [jobs, logs] = await Promise.all([
        db.collection('emailJobs').limit(200).get(), db.collection('emailLogs').limit(200).get()
      ]);
      return Response.json({
        jobs: jobs.docs.map((doc) => { const data = doc.data(); return { id: doc.id,
          orderId: data.orderId || '', eventType: data.eventType || '', to: data.to || '',
          state: data.state || '', attempts: Number(data.attempts || 0), lastError: data.lastError || '',
          sentAt: dateValue(data.sentAt) }; }),
        logs: logs.docs.map((doc) => { const data = doc.data(); return { id: doc.id,
          orderId: data.orderId || '', status: data.status || '', sentTo: data.sentTo || '',
          sentAt: dateValue(data.sentAt) }; })
      }, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) { return respondError(error); }
  }
};
