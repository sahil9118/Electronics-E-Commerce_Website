import crypto from 'node:crypto';
import { getSuperAdminDatabase, requireSuperAdmin, respondError, methodNotAllowed, SuperAdminError, admin } from '../../server/super-admin-core.mjs';

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;
function imageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return ['image/jpeg', 'jpg'];
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return ['image/png', 'png'];
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return ['image/webp', 'webp'];
  return null;
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') return methodNotAllowed(['POST']);
    try {
      await requireSuperAdmin(request);
      getSuperAdminDatabase();
      if (Number(request.headers.get('content-length') || 0) > MAX_IMAGE_BYTES) {
        throw new SuperAdminError('Image must be 3 MB or smaller.', 413);
      }
      const bytes = Buffer.from(await request.arrayBuffer());
      if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) throw new SuperAdminError('Image must be 3 MB or smaller.', 413);
      const type = imageType(bytes);
      if (!type) throw new SuperAdminError('Upload a JPG, PNG, or WebP image.');
      const [contentType, extension] = type;
      const declared = request.headers.get('content-type')?.split(';')[0].trim();
      if (declared !== contentType) throw new SuperAdminError('Image type does not match file contents.');
      const bucketName = process.env.FIREBASE_STORAGE_BUCKET || 'electronics-ecommerce-c05da.firebasestorage.app';
      const objectPath = `products/super-admin/${crypto.randomUUID()}.${extension}`;
      const token = crypto.randomUUID();
      await admin.storage().bucket(bucketName).file(objectPath).save(bytes, {
        resumable: false, contentType,
        metadata: { metadata: { firebaseStorageDownloadTokens: token } }
      });
      const url = `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/${encodeURIComponent(objectPath)}?alt=media&token=${token}`;
      return Response.json({ url, path: objectPath }, { status: 201 });
    } catch (error) { return respondError(error); }
  }
};
