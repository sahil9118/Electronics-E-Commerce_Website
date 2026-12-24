import { SuperAdminError, admin } from './super-admin-core.mjs';

const statuses = new Set(['draft', 'active', 'archived']);
const cleanText = (value, label, max = 500) => {
  const text = String(value ?? '').trim();
  if (!text || text.length > max || /[<>\"]/.test(text)) throw new SuperAdminError(`Enter a valid ${label}.`);
  return text;
};
const optionalText = (value, label, max = 500) => value == null || value === '' ? '' : cleanText(value, label, max);
const money = (value, label, allowZero = false) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < (allowZero ? 0 : 0.01) || Math.round(number * 100) !== number * 100) {
    throw new SuperAdminError(`Enter a valid ${label}.`);
  }
  return number;
};
const slugify = (value) => String(value || '').toLowerCase().normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);

export function productStatus(product) {
  return statuses.has(product.status) ? product.status : product.active === false ? 'draft' : 'active';
}

export function validateProduct(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new SuperAdminError('Invalid product.');
  const name = cleanText(input.name, 'title', 180);
  const slug = slugify(input.slug || name);
  if (slug.length < 2) throw new SuperAdminError('Enter a valid slug.');
  const sku = cleanText(input.sku, 'SKU', 80);
  const description = cleanText(input.description, 'description', 5000);
  const sellingPrice = money(input.sellingPrice, 'price');
  const compareAtPrice = input.compareAtPrice === '' || input.compareAtPrice == null
    ? 0 : money(input.compareAtPrice, 'compare-at price');
  if (compareAtPrice && compareAtPrice <= sellingPrice) {
    throw new SuperAdminError('Compare-at price must be higher than the selling price.');
  }
  const stock = Number(input.stock);
  if (!Number.isInteger(stock) || stock < 0 || stock > 1000000) throw new SuperAdminError('Enter a valid stock quantity.');
  const category = cleanText(input.category, 'category', 100);
  const brand = optionalText(input.brand, 'brand', 100);
  const status = String(input.status || 'draft');
  if (!statuses.has(status)) throw new SuperAdminError('Invalid product status.');
  const inputImages = input.images || [];
  if (!Array.isArray(inputImages)) throw new SuperAdminError('Product images must be valid URLs.');
  const frontImageUrl = String(input.frontImageUrl || inputImages[0] || '');
  const galleryImageUrls = input.galleryImageUrls || inputImages.slice(1);
  if (!Array.isArray(galleryImageUrls)) throw new SuperAdminError('Product images must be valid URLs.');
  const images = [frontImageUrl, ...galleryImageUrls];
  if (!frontImageUrl || images.length > 12 || images.some((url) => typeof url !== 'string' ||
      url.length > 2000 || /[\s"'<>`]/.test(url) || !(/^(https:\/\/|\/assets\/|assets\/)/.test(url)))) {
    throw new SuperAdminError('Product images must be valid URLs.');
  }
  const variants = input.variants || [];
  if (!Array.isArray(variants) || variants.length > 20 || variants.some((v) =>
    !v || typeof v !== 'object' || Array.isArray(v) ||
    !String(v.name || '').trim() || String(v.name).length > 80 || /[<>]/.test(String(v.name)) ||
    String(v.value || '').length > 100 || /[<>]/.test(String(v.value || '')))) {
    throw new SuperAdminError('Variants must have a name and a short value.');
  }
  return {
    name, slug, sku, description,
    price: compareAtPrice || sellingPrice,
    discountPrice: compareAtPrice ? sellingPrice : 0,
    stock, category, brand, status, active: status === 'active',
    is_archived: status === 'archived', frontImageUrl, galleryImageUrls, images,
    variants: variants.map((v) => ({ name: String(v.name).trim(), value: String(v.value || '').trim() }))
  };
}

export function productForEditor(id, data) {
  const status = productStatus(data);
  const regular = Number(data.price || 0);
  const sale = Number(data.discountPrice || 0);
  const discounted = sale > 0 && sale < regular;
  return {
    id, name: data.name || '', slug: data.slug || slugify(data.name), sku: data.sku || '',
    description: data.description || '', sellingPrice: discounted ? sale : regular,
    compareAtPrice: discounted ? regular : 0, stock: Number(data.stock || 0),
    category: data.category || '', brand: data.brand || '', status,
    frontImageUrl: data.frontImageUrl || data.images?.[0] || data.image || '',
    galleryImageUrls: Array.isArray(data.galleryImageUrls) ? data.galleryImageUrls
      : Array.isArray(data.images) ? data.images.slice(1) : [],
    images: Array.isArray(data.images) ? data.images : data.image ? [data.image] : [],
    variants: Array.isArray(data.variants) ? data.variants : []
  };
}

export async function saveProduct(db, actor, input, productId = null, createId = null) {
  if (!productId && !input?.frontImageUrl) throw new SuperAdminError('Add a Front Image before saving this product.');
  const values = validateProduct(input);
  if (createId && !/^[A-Za-z0-9_-]{1,150}$/.test(createId)) throw new SuperAdminError('Invalid product ID.');
  const productRef = productId || createId ? db.collection('products').doc(productId || createId) : db.collection('products').doc();
  const slugRef = db.collection('productSlugs').doc(values.slug);
  const auditRef = db.collection('superAdminAudit').doc();
  await db.runTransaction(async (tx) => {
    const existingSnap = productId || createId ? await tx.get(productRef) : null;
    if (productId && !existingSnap.exists) throw new SuperAdminError('Product not found.', 404);
    if (createId && existingSnap.exists) throw new SuperAdminError('Product ID already exists.', 409);
    const existing = productId ? existingSnap.data() : null;
    const slugSnap = await tx.get(slugRef);
    if (slugSnap.exists && slugSnap.data().productId !== productRef.id) {
      throw new SuperAdminError('This slug is already used by another product.', 409);
    }
    const oldSlug = existing?.slug;
    if (oldSlug && oldSlug !== values.slug) {
      const oldRef = db.collection('productSlugs').doc(oldSlug);
      const oldSnap = await tx.get(oldRef);
      if (oldSnap.exists && oldSnap.data().productId === productRef.id) tx.delete(oldRef);
    }
    const timestamp = admin.firestore.FieldValue.serverTimestamp();
    tx.set(slugRef, { productId: productRef.id, updatedAt: timestamp });
    if (existing) tx.update(productRef, { ...values, updatedAt: timestamp });
    else tx.create(productRef, { ...values, featured: false, bestSeller: false, createdAt: timestamp, updatedAt: timestamp });
    const statusChanged = existing && productStatus(existing) !== values.status;
    const action = !existing ? 'create' : !statusChanged ? 'update'
      : values.status === 'archived' ? 'archive' : values.status === 'active' ? 'restore' : 'draft';
    tx.create(auditRef, {
      actorUid: actor.uid, actorEmail: actor.email || '',
      action,
      productId: productRef.id, productName: values.name, timestamp
    });
  });
  return { id: productRef.id };
}

export async function setProductStatus(db, actor, productId, status) {
  if (!statuses.has(status)) throw new SuperAdminError('Invalid product status.');
  const ref = db.collection('products').doc(productId);
  const audit = db.collection('superAdminAudit').doc();
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new SuperAdminError('Product not found.', 404);
    const current = productStatus(snap.data());
    if (current === status) return;
    const timestamp = admin.firestore.FieldValue.serverTimestamp();
    tx.update(ref, { status, active: status === 'active', is_archived: status === 'archived', updatedAt: timestamp });
    tx.create(audit, {
      actorUid: actor.uid, actorEmail: actor.email || '',
      action: status === 'archived' ? 'archive' : status === 'active' ? 'restore' : 'draft',
      productId, productName: snap.data().name || '', timestamp
    });
  });
  return { id: productId, status };
}
