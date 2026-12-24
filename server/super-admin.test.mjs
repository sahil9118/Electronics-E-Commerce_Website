import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSuperAdminRole, SuperAdminError } from './super-admin-core.mjs';
import { productForEditor, validateProduct, saveProduct, setProductStatus } from './super-admin-products.mjs';

const input = {
  name: 'Galaxy Phone', slug: 'galaxy-phone', sku: 'GAL-01',
  description: 'A smartphone', sellingPrice: 900, compareAtPrice: 1000,
  stock: 9, category: 'Smartphones', brand: 'Samsung', status: 'active',
  images: ['https://example.com/phone.webp'], variants: []
};

test('requires the exact super_admin claim', () => {
  assert.throws(() => assertSuperAdminRole(null), (error) => error instanceof SuperAdminError && error.status === 401);
  assert.throws(() => assertSuperAdminRole({ admin: true, role: 'admin' }), (error) => error instanceof SuperAdminError && error.status === 403);
  assert.doesNotThrow(() => assertSuperAdminRole({ role: 'super_admin' }));
});

test('maps new fields onto the legacy storefront product schema', () => {
  const product = validateProduct(input);
  assert.equal(product.price, 1000);
  assert.equal(product.discountPrice, 900);
  assert.equal(product.active, true);
  assert.equal(product.stock, 9);
  assert.equal(product.frontImageUrl, 'https://example.com/phone.webp');
  assert.deepEqual(product.galleryImageUrls, []);
  assert.deepEqual(product.images, ['https://example.com/phone.webp']);
  assert.equal(productForEditor('p1', product).sellingPrice, 900);
  assert.equal(productForEditor('old', { image: 'https://example.com/old.jpg' }).frontImageUrl, 'https://example.com/old.jpg');
  assert.equal(validateProduct({ ...input, status: 'archived' }).active, false);
  assert.throws(() => validateProduct({ ...input, images: [], frontImageUrl: '' }), /images/i);
  assert.deepEqual(validateProduct({ ...input, frontImageUrl: 'https://example.com/front.jpg',
    galleryImageUrls: ['https://example.com/back.jpg'] }).images,
    ['https://example.com/front.jpg', 'https://example.com/back.jpg']);
  assert.throws(() => validateProduct({ ...input, images: ['javascript:alert(1)'] }), /images/i);
});

test('new Super Admin products require an explicit Front Image', async () => {
  await assert.rejects(saveProduct(null, null, input), /Front Image/);
});

test('archiving updates only catalog visibility and records an audit event', async () => {
  const product = { name: 'Galaxy Phone', active: true, stock: 9, price: 1000 };
  const writes = [];
  const db = { collection(name) { return { doc(id) { return { id: id || 'audit1', path: `${name}/${id || 'audit1'}` }; } }; },
    async runTransaction(fn) {
      return fn({
        async get(ref) { return { exists: ref.path === 'products/p1', data: () => product }; },
        update(ref, value) { writes.push({ path: ref.path, value }); },
        create(ref, value) { writes.push({ path: ref.path, value }); }
      });
    } };
  await setProductStatus(db, { uid: 'owner', email: 'owner@example.com' }, 'p1', 'archived');
  assert.equal(writes[0].path, 'products/p1');
  assert.equal(writes[0].value.active, false);
  assert.equal(writes[0].value.stock, undefined);
  assert.equal(writes[1].path, 'superAdminAudit/audit1');
  assert.equal(writes[1].value.action, 'archive');
});
