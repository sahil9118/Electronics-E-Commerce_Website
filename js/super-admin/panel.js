import { api, logout, requireRole } from './auth.js';

const $ = (id) => document.getElementById(id);
const form = $('productForm');
let products = [];
let categories = [];
let editingId = null;
let images = [];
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
function effectiveImage(product) { return product.images?.[0] || ''; }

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
  } catch (error) { blankRow($('productRows'), 6, error.message); notice(error.message, true); }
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
  } catch (error) { blankRow($('auditRows'), 5, error.message); }
}
async function changeStatus(product, status) {
  const verb = status === 'archived' ? 'archive' : 'restore';
  if (!confirm(`${verb[0].toUpperCase()}${verb.slice(1)} “${product.name}”?`)) return;
  try {
    await api(`product?id=${encodeURIComponent(product.id)}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statusOnly: true, status })
    });
    notice(`Product ${status === 'archived' ? 'removed from the store' : 'restored'}.`);
    await Promise.all([loadProducts(), loadAudit()]);
  } catch (error) { notice(error.message, true); }
}

function releasePreviews() {
  for (const image of images) if (image.preview) URL.revokeObjectURL(image.preview);
}
function renderImages() {
  const list = $('imageList'); list.replaceChildren();
  images.forEach((image, index) => {
    const item = document.createElement('div'); item.className = 'sa-image-item';
    const img = document.createElement('img'); img.src = image.preview || image.url; img.alt = `Product image ${index + 1}`;
    const controls = document.createElement('div');
    controls.append(button('←', () => moveImage(index, -1)));
    controls.append(button('→', () => moveImage(index, 1)));
    controls.append(button('×', () => { if (image.preview) URL.revokeObjectURL(image.preview); images.splice(index, 1); renderImages(); }, true));
    item.append(img, controls); list.appendChild(item);
  });
}
function moveImage(index, direction) {
  const next = index + direction;
  if (next < 0 || next >= images.length) return;
  [images[index], images[next]] = [images[next], images[index]];
  renderImages();
}
function closeEditor() {
  releasePreviews(); images = [];
  $('editor').hidden = true;
  form.reset();
}
function openEditor(product = null) {
  closeEditor();
  editingId = product?.id || null;
  slugTouched = Boolean(product);
  $('editorTitle').textContent = product ? `Edit ${product.name}` : 'Add product';
  if (product) {
    for (const field of ['name', 'slug', 'sku', 'description', 'sellingPrice', 'compareAtPrice', 'stock', 'brand', 'status']) {
      form.elements[field].value = product[field] ?? '';
    }
    form.elements.variants.value = (product.variants || []).map((v) => `${v.name}: ${v.value}`).join('\n');
    images = (product.images || []).map((url) => ({ url }));
  }
  const category = product?.category || '';
  $('categorySelect').value = category;
  renderImages(); $('editor').hidden = false;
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
    variants, images: images.map((image) => image.url) };
}
async function uploadPendingImages() {
  for (const image of images) {
    if (!image.file) continue;
    const result = await api('upload', {
      method: 'POST', headers: { 'Content-Type': image.file.type }, body: image.file
    });
    image.url = result.url;
    delete image.file;
    if (image.preview) { URL.revokeObjectURL(image.preview); delete image.preview; }
  }
  renderImages();
}
async function saveProduct(event) {
  event.preventDefault();
  const save = $('saveProduct'); save.disabled = true; save.textContent = 'Saving…';
  try {
    if (images.length > 12) throw new Error('Use at most 12 images.');
    await uploadPendingImages();
    const payload = formPayload();
    await api(editingId ? `product?id=${encodeURIComponent(editingId)}` : 'products', {
      method: editingId ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    closeEditor(); notice('Product saved. Storefront listeners will update automatically.');
    await Promise.all([loadProducts(), loadAudit()]);
  } catch (error) { notice(error.message, true); }
  finally { save.disabled = false; save.textContent = 'Save product'; }
}

async function start() {
  const user = await requireRole();
  if (!user) return;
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
  $('imageFiles').addEventListener('change', (event) => {
    for (const file of event.target.files) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) {
        notice(`${file.name}: use a JPG, PNG, or WebP under 3 MB.`, true); continue;
      }
      if (images.length >= 12) { notice('Use at most 12 images.', true); break; }
      images.push({ file, preview: URL.createObjectURL(file) });
    }
    event.target.value = '';
    renderImages();
  });
  form.addEventListener('submit', saveProduct);
  try { categories = (await api('categories')).categories; } catch (error) { notice(error.message, true); }
  await Promise.all([loadProducts(), loadAudit()]);
}
start();
