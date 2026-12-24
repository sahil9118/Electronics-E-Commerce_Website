import { ref, uploadBytes, getDownloadURL } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';

export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;
const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

export function validateProductImage(file) {
  if (!file || !(file.type in extensions)) throw new Error('Choose a JPG, PNG, or WebP image.');
  if (file.size <= 0 || file.size > MAX_PRODUCT_IMAGE_BYTES) throw new Error('Each image must be 5 MB or smaller.');
  return extensions[file.type];
}

export async function uploadProductImage(storage, productId, kind, file) {
  const extension = validateProductImage(file);
  if (!/^[A-Za-z0-9_-]{1,150}$/.test(productId) || !['front', 'gallery'].includes(kind)) {
    throw new Error('Invalid product image destination.');
  }
  // A unique path preserves every previously uploaded file, including images in past orders.
  const path = `products/${productId}/${kind}/${crypto.randomUUID()}.${extension}`;
  const uploaded = await uploadBytes(ref(storage, path), file, { contentType: file.type });
  return getDownloadURL(uploaded.ref);
}

export function createProductImageEditor(root, storage, onError = () => {}) {
  let front = null;
  let gallery = [];
  root.classList.add('product-image-editor');
  root.innerHTML = `
    <div class="pie-block"><div><strong>Front Image <span class="pie-required">*</span></strong><p>Primary cover photo shown on product cards.</p></div>
      <div class="pie-drop" id="pieFrontDrop" role="button" tabindex="0" aria-label="Choose or drop Front Image">Choose or drop a JPG, PNG, or WebP image (max 5 MB)</div>
      <input id="pieFrontInput" type="file" accept="image/jpeg,image/png,image/webp" hidden />
      <div id="pieFrontPreview"></div>
    </div>
    <div class="pie-block"><div><strong>Additional gallery / back images</strong><p>Optional. Reorder to control the detail-page gallery.</p></div>
      <div class="pie-drop" id="pieGalleryDrop" role="button" tabindex="0" aria-label="Choose or drop gallery images">Choose or drop additional images (up to 11)</div>
      <input id="pieGalleryInput" type="file" accept="image/jpeg,image/png,image/webp" multiple hidden />
      <div id="pieGalleryPreview" class="pie-gallery"></div>
    </div>`;
  const frontInput = root.querySelector('#pieFrontInput');
  const galleryInput = root.querySelector('#pieGalleryInput');

  function revoke(item) { if (item?.preview) URL.revokeObjectURL(item.preview); }
  function setFrontFile(file) {
    try { validateProductImage(file); }
    catch (error) { onError(error.message); return; }
    revoke(front);
    front = { file, preview: URL.createObjectURL(file) };
    render();
  }
  function addGalleryFiles(files) {
    for (const file of files) {
      if (gallery.length >= 11) { onError('Use at most 11 additional images.'); break; }
      try { validateProductImage(file); }
      catch (error) { onError(`${file.name}: ${error.message}`); continue; }
      gallery.push({ file, preview: URL.createObjectURL(file) });
    }
    render();
  }
  function imageCard(item, label, onRemove, onLeft, onRight, onReplace) {
    const card = document.createElement('div'); card.className = 'pie-image-card';
    const img = document.createElement('img'); img.src = item.preview || item.url; img.alt = label;
    const actions = document.createElement('div');
    const action = (text, title, handler) => {
      const button = document.createElement('button'); button.type = 'button';
      button.textContent = text; button.title = title; button.setAttribute('aria-label', title);
      button.addEventListener('click', (event) => { event.stopPropagation(); handler(); });
      actions.appendChild(button);
    };
    if (onLeft) action('←', 'Move image left', onLeft);
    if (onRight) action('→', 'Move image right', onRight);
    if (onReplace) action('Replace', 'Replace Front Image', onReplace);
    action('×', `Remove ${label}`, onRemove);
    card.append(img, actions);
    return card;
  }
  function render() {
    const frontBox = root.querySelector('#pieFrontPreview'); frontBox.replaceChildren();
    if (front) frontBox.appendChild(imageCard(front, 'Front Image preview', () => { revoke(front); front = null; render(); }, null, null, () => frontInput.click()));
    const galleryBox = root.querySelector('#pieGalleryPreview'); galleryBox.replaceChildren();
    gallery.forEach((item, index) => galleryBox.appendChild(imageCard(item, `Gallery image ${index + 1}`,
      () => { revoke(item); gallery.splice(index, 1); render(); },
      index > 0 ? () => { [gallery[index - 1], gallery[index]] = [gallery[index], gallery[index - 1]]; render(); } : null,
      index < gallery.length - 1 ? () => { [gallery[index + 1], gallery[index]] = [gallery[index], gallery[index + 1]]; render(); } : null)));
  }
  function bindDrop(dropId, input, handler) {
    const zone = root.querySelector(dropId);
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); input.click(); } });
    zone.addEventListener('dragover', (event) => { event.preventDefault(); zone.classList.add('pie-dragover'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('pie-dragover'));
    zone.addEventListener('drop', (event) => { event.preventDefault(); zone.classList.remove('pie-dragover'); handler(event.dataTransfer.files); });
    input.addEventListener('change', () => { handler(input.files); input.value = ''; });
  }
  bindDrop('#pieFrontDrop', frontInput, (files) => { if (files[0]) setFrontFile(files[0]); });
  bindDrop('#pieGalleryDrop', galleryInput, addGalleryFiles);

  return {
    setInitial(frontUrl = '', galleryUrls = []) {
      revoke(front); gallery.forEach(revoke);
      front = frontUrl ? { url: frontUrl } : null;
      gallery = galleryUrls.filter(Boolean).slice(0, 11).map((url) => ({ url }));
      render();
    },
    hasFront() { return Boolean(front); },
    async uploadAll(productId) {
      if (!front) throw new Error('Add a Front Image before saving this product.');
      if (front.file) {
        front.url = await uploadProductImage(storage, productId, 'front', front.file);
        revoke(front); delete front.file; delete front.preview;
      }
      for (const item of gallery) {
        if (!item.file) continue;
        item.url = await uploadProductImage(storage, productId, 'gallery', item.file);
        revoke(item); delete item.file; delete item.preview;
      }
      render();
      return { frontImageUrl: front.url, galleryImageUrls: gallery.map((item) => item.url),
        images: [front.url, ...gallery.map((item) => item.url)] };
    },
    destroy() { revoke(front); gallery.forEach(revoke); }
  };
}
