import { api, db, storage, logout, requireRole } from './auth.js';
import { collection, doc, getDocs, setDoc, updateDoc, serverTimestamp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { createProductImageEditor } from '../admin/product-images.js';

const $ = (id) => document.getElementById(id);
const form = $('productForm');
let products = [];
let categories = [];
let editingId = null;
let imageEditor;
let pendingId = null;
let slugTouched = false;

function notice(message, error = false) {
  const box = $('notice');
  box.textContent = message;
  box.classList.toggle('error', error);
  box.hidden = !message;
  if (message) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
function cell(row, value) {
  const td = row.insertCell();
  td.textContent = value == null ? '' : String(value);
  return td;
}
function button(text, onClick, danger = false) {
  const el = document.createElement('button');
  el.type = 'button';
  el.textContent = text;
  if (danger) el.className = 'danger';
  el.addEventListener('click', onClick);
  return el;
}
function blankRow(body, columns, text) {
  body.replaceChildren();
  const row = body.insertRow();
  cell(row, text).colSpan = columns;
}
function option(select, value, text) {
  const item = document.createElement('option');
  item.value = value;
  item.textContent = text;
  select.appendChild(item);
}
function slugify(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100);
}
function effectiveImage(product) { return product.frontImageUrl || product.images?.[0] || ''; }

function renderFilters() {
  const names = [...new Set([...categories, ...products.map((p) => p.category)].filter(Boolean))].sort();
  const filter = $('categoryFilter');
  const selected = filter.value;
  filter.replaceChildren();
  option(filter, '', 'All categories');
  for (const name of names) option(filter, name, name);
  filter.value = selected;
  const selector = $('categoryOptions');
  selector.replaceChildren();
  for (const name of names) option(selector, name, name);
}

function renderProducts() {
  $('totalCount').textContent = products.length;
  for (const status of ['active', 'draft', 'archived']) {
    $(`${status}Count`).textContent = products.filter((p) => p.status === status).length;
  }
  const query = $('search').value.trim().toLowerCase();
  const category = $('categoryFilter').value;
  const status = $('statusFilter').value;
  const filtered = products.filter((p) =>
    (!query || [p.name, p.slug, p.sku].some((value) => String(value || '').toLowerCase().includes(query))) &&
    (!category || p.category === category) && (!status || p.status === status));
  const body = $('productRows');
  body.replaceChildren();
  if (!filtered.length) { blankRow(body, 6, 'No products match these filters.'); return; }
  for (const product of filtered) {
    const row = body.insertRow();
    const nameCell = row.insertCell();
    const wrap = document.createElement('div');
    wrap.className = 'sa-product-cell';
    if (effectiveImage(product)) {
      const img = document.createElement('img');
      img.src = effectiveImage(product);
      img.alt = '';
      wrap.appendChild(img);
    }
    const labels = document.createElement('span');
    const title = document.createElement('strong'); title.textContent = product.name;
    const sku = document.createElement('small'); sku.textContent = product.sku || product.slug;
    labels.append(title, sku); wrap.appendChild(labels); nameCell.appendChild(wrap);
    cell(row, product.category);
    cell(row, `₹${Number(product.sellingPrice || 0).toLocaleString('en-IN')}`);
    const stock = cell(row, product.stock);
    stock.className = `sa-stock ${product.stock === 0 ? 'out' : product.stock <= 5 ? 'low' : ''}`;
    const state = cell(row, '');
    const badge = document.createElement('span'); badge.className = `sa-badge ${product.status}`;
    badge.textContent = product.status; state.appendChild(badge);
    const actions = row.insertCell(); actions.className = 'sa-actions';
    actions.appendChild(button('Edit', () => openEditor(product)));
    if (product.status === 'archived') actions.appendChild(button('Restore', () => changeStatus(product, 'active')));
    else actions.appendChild(button('Archive', () => changeStatus(product, 'archived'), true));
  }
}

async function loadProducts() {
  try {
    products = (await api('products')).products;
    renderFilters(); renderProducts();
  } catch {
    try {
      const snap = await getDocs(collection(db, 'products'));
      products = snap.docs.map((d) => {
        const data = d.data();
        const status = data.status || (data.active === false ? 'archived' : 'active');
        return {
          id: d.id,
          ...data,
          sellingPrice: data.sellingPrice ?? data.discountPrice ?? data.price ?? 0,
          compareAtPrice: data.compareAtPrice ?? data.price ?? 0,
          status
        };
      });
      notice('');
      renderFilters(); renderProducts();
    } catch (error) {
      blankRow($('productRows'), 6, error.message);
      notice(error.message, true);
    }
  }
}
async function loadAudit() {
  try {
    const events = (await api('audit')).events;
    const body = $('auditRows'); body.replaceChildren();
    if (!events.length) { blankRow(body, 5, 'No Super Admin changes yet.'); return; }
    for (const event of events) {
      const row = body.insertRow();
      cell(row, event.timestamp ? new Date(event.timestamp).toLocaleString() : '—');
      cell(row, event.actor); cell(row, event.action); cell(row, event.productName); cell(row, event.productId);
    }
  } catch {
    try {
      const snap = await getDocs(collection(db, 'activityLogs'));
      const body = $('auditRows'); body.replaceChildren();
      if (snap.empty) { blankRow(body, 5, 'No Super Admin changes yet.'); return; }
      for (const d of snap.docs) {
        const event = d.data();
        const row = body.insertRow();
        const when = event.createdAt?.toDate ? event.createdAt.toDate().toLocaleString() : '—';
        cell(row, when);
        cell(row, event.actorEmail || '—'); cell(row, event.action || '—'); cell(row, event.detail || '—'); cell(row, event.targetId || d.id);
      }
    } catch (error) { blankRow($('auditRows'), 5, error.message); }
  }
}
async function changeStatus(product, status) {
  const verb = status === 'archived' ? 'archive' : 'restore';
  if (!confirm(`${verb[0].toUpperCase()}${verb.slice(1)} “${product.name}”?`)) return;
  try {
    try {
      await api(`product?id=${encodeURIComponent(product.id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ statusOnly: true, status })
      });
    } catch {
      await updateDoc(doc(db, 'products', product.id), {
        status,
        active: status === 'active'
      });
    }
    notice(`Product ${status === 'archived' ? 'removed from the store' : 'restored'}.`);
    await Promise.all([loadProducts(), loadAudit()]);
  } catch (error) { notice(error.message, true); }
}

function closeEditor() {
  imageEditor?.setInitial();
  pendingId = null;
  $('editor').hidden = true;
  form.reset();
}
function openEditor(product = null) {
  closeEditor();
  editingId = product?.id || null;
  pendingId = editingId || doc(collection(db, 'products')).id;
  slugTouched = Boolean(product);
  $('editorTitle').textContent = product ? `Edit ${product.name}` : 'Add product';
  if (product) {
    for (const field of ['name', 'slug', 'sku', 'description', 'sellingPrice', 'compareAtPrice', 'stock', 'brand', 'status']) {
      form.elements[field].value = product[field] ?? '';
    }
    form.elements.variants.value = (product.variants || []).map((v) => `${v.name}: ${v.value}`).join('\n');
  }
  imageEditor.setInitial(product?.frontImageUrl || product?.images?.[0] || '',
    product?.galleryImageUrls || product?.images?.slice(1) || []);
  const category = product?.category || '';
  $('categorySelect').value = category;
  $('editor').hidden = false;
  $('editor').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function formPayload() {
  const values = Object.fromEntries(new FormData(form));
  const variants = values.variants.trim() ? values.variants.split('\n').filter((line) => line.trim()).map((line) => {
    const divider = line.indexOf(':');
    if (divider <= 0) throw new Error('Use “Name: Value” for each variant.');
    return { name: line.slice(0, divider).trim(), value: line.slice(divider + 1).trim() };
  }) : [];
  return { name: values.name, slug: values.slug, sku: values.sku, description: values.description,
    sellingPrice: Number(values.sellingPrice), compareAtPrice: values.compareAtPrice ? Number(values.compareAtPrice) : 0,
    stock: Number(values.stock), category: values.category, brand: values.brand, status: values.status,
    variants };
}
async function saveProduct(event) {
  event.preventDefault();
  const save = $('saveProduct'); save.disabled = true; save.textContent = 'Saving…';
  try {
    const payload = { ...formPayload(), ...await imageEditor.uploadAll(pendingId) };
    if (!editingId) payload.productId = pendingId;
    try {
      await api(editingId ? `product?id=${encodeURIComponent(editingId)}` : 'products', {
        method: editingId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } catch {
      const targetId = editingId || pendingId;
      const images = [payload.frontImageUrl, ...(payload.galleryImageUrls || [])].filter(Boolean);
      const docData = {
        ...payload,
        price: payload.compareAtPrice > 0 ? payload.compareAtPrice : payload.sellingPrice,
        discountPrice: payload.sellingPrice,
        images,
        image: images[0] || '',
        active: payload.status === 'active',
        updatedAt: serverTimestamp(),
        ...(!editingId ? { createdAt: serverTimestamp() } : {})
      };
      if (editingId) await updateDoc(doc(db, 'products', targetId), docData);
      else await setDoc(doc(db, 'products', targetId), docData);
    }
    closeEditor(); notice('Product saved. Storefront listeners will update automatically.');
    await Promise.all([loadProducts(), loadAudit()]);
  } catch (error) { notice(error.message, true); }
  finally { save.disabled = false; save.textContent = 'Save product'; }
}

async function start() {
  const user = await requireRole();
  if (!user) return;
  imageEditor = createProductImageEditor($('productImageEditor'), storage, (message) => notice(message, true));
  document.documentElement.style.removeProperty('visibility');
  document.documentElement.classList.remove('sa-pending');
  $('actorEmail').textContent = user.email || '';
  $('logout').addEventListener('click', logout);
  $('newProduct').addEventListener('click', () => openEditor());
  $('closeEditor').addEventListener('click', closeEditor);
  $('cancelEdit').addEventListener('click', closeEditor);
  $('refreshAudit').addEventListener('click', loadAudit);
  for (const id of ['search', 'categoryFilter', 'statusFilter']) $(id).addEventListener(id === 'search' ? 'input' : 'change', renderProducts);
  form.elements.name.addEventListener('input', () => { if (!slugTouched) form.elements.slug.value = slugify(form.elements.name.value); });
  form.elements.slug.addEventListener('input', () => { slugTouched = true; });
  form.addEventListener('submit', saveProduct);
  try { categories = (await api('categories')).categories; } catch {
    try {
      const cSnap = await getDocs(collection(db, 'categories'));
      categories = cSnap.docs.map((d) => d.data().name || d.id).filter(Boolean);
    } catch { categories = []; }
  }
  await Promise.all([loadProducts(), loadAudit()]);
}
start();
