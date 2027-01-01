import { auth, db } from "./firebase-config.js";
import { escapeHtml } from "./escape.js";
import { showToast } from "./navbar.js?v=20261231-align1";
import {
  franchiseBadgeHtml,
  extractWarranty,
  extractKeyFeatures,
  extractTopSpecs,
  renderStarsSvg,
  computeReviewStats,
  getReviewsForProduct,
  mountReviewsController
} from "./product-info-reviews.js?v=20270101-pol1";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const HOLD_MS = 400;
const MOVE_LIMIT = 10;
const money = (value) => `₹${Number(value).toLocaleString("en-IN")}`;
let getProduct = () => null;
let active = null;
let press = null;
let suppressClick = false;
let suppressionTimer = null;
let lastPointerDown = null;
let restoreFocus = null;
let previousOverflow = "";
let previousHtmlOverflow = "";
let modalGesture = null;
let imageIndex = 0;

function productImages(product) {
  return (Array.isArray(product.images) ? product.images : [product.image]).filter(Boolean);
}

function features(product) {
  if (Array.isArray(product.features)) return product.features.filter(Boolean).slice(0, 4);
  if (product.specifications && typeof product.specifications === "object") {
    return Object.entries(product.specifications).filter(([, value]) => value != null && String(value).trim()).slice(0, 4).map(([key, value]) => `${key}: ${value}`);
  }
  return [];
}

function showImage(index) {
  if (!active) return;
  const images = productImages(active.product);
  if (!images.length) return;
  imageIndex = (index + images.length) % images.length;
  const main = active.dialog.querySelector(".qv-main-image");
  main.src = images[imageIndex];
  main.alt = `${active.product.imageAlt || active.product.name}, image ${imageIndex + 1}`;
  active.dialog.querySelectorAll("[data-qv-image]").forEach((button) => {
    const selected = Number(button.dataset.qvImage) === imageIndex;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-current", String(selected));
  });
}

function focusable() {
  return [...active.dialog.querySelectorAll('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')].filter((el) => el.getClientRects().length);
}

function animateDialog(opening) {
  if (!active) return Promise.resolve();
  const { dialog, card } = active;
  const cardRect = card.isConnected ? card.getBoundingClientRect() : active.cardRect;
  const dialogRect = dialog.getBoundingClientRect();
  const dx = cardRect.left + cardRect.width / 2 - (dialogRect.left + dialogRect.width / 2);
  const dy = cardRect.top + cardRect.height / 2 - (dialogRect.top + dialogRect.height / 2);
  const scale = Math.max(0.15, Math.min(0.75, cardRect.width / dialogRect.width));
  const from = `translate(${dx}px, ${dy}px) scale(${scale})`;
  const frames = opening
    ? [{ transform: from, opacity: 0.45 }, { transform: "translate(0, 0) scale(1.025)", opacity: 1, offset: 0.75 }, { transform: "translate(0, 0) scale(1)", opacity: 1 }]
    : [{ transform: "translate(0, 0) scale(1)", opacity: 1 }, { transform: from, opacity: 0 }];
  return dialog.animate(frames, { duration: opening ? 320 : 230, easing: opening ? "cubic-bezier(.18,.85,.28,1)" : "ease-in", fill: "forwards" }).finished.catch(() => {});
}

function openPreview(card, product) {
  if (active || !product) return;
  const images = productImages(product);
  const price = Number(product.price || 0);
  const discount = Number(product.discountPrice || 0);
  const hasDiscount = discount > 0 && discount < price;
  const stock = Number(product.stock ?? 0);
  const detailsUrl = `product-details.html?id=${encodeURIComponent(product.id)}`;
  const featureItems = extractKeyFeatures(product, 5);
  const featureLower = new Set(featureItems.map((f) => String(f).toLowerCase()));
  const specItems = extractTopSpecs(product, 6).filter(
    ([k, v]) => !featureLower.has(`${k}: ${v}`.toLowerCase())
  );
  const warranty = extractWarranty(product);
  const revStats = computeReviewStats(getReviewsForProduct(product.id));
  const rating = revStats.total > 0 ? revStats.average : Number(product.rating || 0);
  const reviewCount = revStats.total;
  const overlay = document.createElement("div");
  overlay.className = "qv-overlay";
  overlay.innerHTML = `<div class="qv-dialog" role="dialog" aria-modal="true" aria-label="${escapeHtml(product.name)} quick view" tabindex="-1">
    <button type="button" class="qv-close" data-qv-close aria-label="Close quick view">×</button>
    ${images.length ? `<div class="qv-gallery"><div class="qv-image-stage"><img class="qv-main-image" src="${escapeHtml(images[0])}" alt="${escapeHtml(product.imageAlt || product.name)}" draggable="false" />${images.length > 1 ? `<button type="button" class="qv-arrow qv-prev" data-qv-prev aria-label="Previous image">‹</button><button type="button" class="qv-arrow qv-next" data-qv-next aria-label="Next image">›</button>` : ""}</div>${images.length > 1 ? `<div class="qv-dots">${images.map((_, i) => `<button type="button" data-qv-image="${i}" aria-label="Image ${i + 1}" aria-current="${i === 0}"></button>`).join("")}</div><div class="qv-thumbs">${images.map((src, i) => `<button type="button" data-qv-image="${i}" class="${i === 0 ? "is-active" : ""}" aria-label="Show image ${i + 1}"><img src="${escapeHtml(src)}" alt="" loading="lazy" draggable="false" /></button>`).join("")}</div>` : ""}</div>` : ""}
    <div class="qv-info">
      <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;margin-bottom:0.25rem;font-size:0.8rem;font-weight:700;color:#64748b;">
        <span>${escapeHtml(product.category || "Electronics")} &bull; ${escapeHtml(product.brand || "Brand")}</span>
        ${franchiseBadgeHtml(product)}
      </div>
      <h2>${escapeHtml(product.name)}</h2>
      <div class="qv-rating">
        ${renderStarsSvg(reviewCount > 0 ? rating : 0, 15)}
        <strong>${reviewCount > 0 ? escapeHtml(rating.toFixed(1)) : "0.0"}</strong>
        <span>(${escapeHtml(String(reviewCount))} ${reviewCount === 1 ? "review" : "reviews"})</span>
      </div>
      ${price > 0 ? `<div class="qv-price"><strong>${money(hasDiscount ? discount : price)}</strong>${hasDiscount ? `<del>${money(price)}</del><span>${Math.round((price - discount) / price * 100)}% off</span>` : ""}</div>` : ""}
      <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;margin-top:0.55rem;">
        ${product.stock != null ? `<span class="em-meta-chip ${stock > 0 ? (stock <= 5 ? "is-lowstock" : "is-instock") : "is-outstock"}">${stock > 0 ? `${stock} in stock` : "Out of Stock"}</span>` : ""}
        ${warranty ? `<span class="em-meta-chip is-warranty">🛡 Warranty: ${escapeHtml(warranty)}</span>` : ""}
      </div>
      ${product.deliveryInfo || product.delivery ? `<p class="qv-delivery">${escapeHtml(String(product.deliveryInfo || product.delivery))}</p>` : ""}
      ${product.description ? `<p style="margin:0.75rem 0 0;font-size:0.9rem;line-height:1.5;color:#475569;">${escapeHtml(String(product.description))}</p>` : ""}
      ${featureItems.length ? `<ul class="qv-features">${featureItems.map((item) => `<li>${escapeHtml(String(item))}</li>`).join("")}</ul>` : ""}
      ${specItems.length ? `<div class="qv-specs-grid">${specItems.map(([k, v]) => `<div class="em-spec-pill"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join("")}</div>` : ""}
      <div class="qv-actions"><button type="button" class="btn btn-accent" data-qv-cart ${stock <= 0 ? "disabled" : ""}>Add to Cart</button><button type="button" class="btn btn-primary" data-qv-buy ${stock <= 0 ? "disabled" : ""}>Buy Now</button><a href="${detailsUrl}" class="btn btn-outline">View Details</a></div>
      <div class="qv-secondary"><button type="button" data-qv-wishlist aria-label="Save to wishlist" aria-pressed="false">♡ Wishlist</button><button type="button" data-qv-share aria-label="Share product">↗ Share</button></div>
      <div class="qv-reviews-mount" data-qv-reviews></div>
    </div>
  </div>`;
  restoreFocus = card;
  previousOverflow = document.body.style.overflow;
  previousHtmlOverflow = document.documentElement.style.overflow;
  document.body.style.overflow = "hidden";
  document.documentElement.style.overflow = "hidden";
  document.body.append(overlay);
  const reviewsMount = overlay.querySelector("[data-qv-reviews]");
  const unmountReviews = reviewsMount ? mountReviewsController(reviewsMount, product, { showAllDefault: true }) : null;
  active = { overlay, dialog: overlay.firstElementChild, card, cardRect: card.getBoundingClientRect(), product, historyPushed: true, closing: false, unmountReviews };
  imageIndex = 0;
  history.pushState({ quickView: true }, "", location.href);
  requestAnimationFrame(() => overlay.classList.add("is-open"));
  animateDialog(true).then(() => { if (active?.overlay === overlay) active.dialog.querySelector("[data-qv-close]").focus(); });
  navigator.vibrate?.(10);
}

async function closePreview(fromHistory = false) {
  if (!active || active.closing) return;
  const current = active;
  current.closing = true;
  current.unmountReviews?.();
  current.overlay.classList.remove("is-open");
  await animateDialog(false);
  current.overlay.remove();
  document.body.style.overflow = previousOverflow;
  document.documentElement.style.overflow = previousHtmlOverflow;
  active = null;
  if (!fromHistory && current.historyPushed) history.back();
  const replacementCard = [...document.querySelectorAll(".product-card[data-product-id]")].find((card) => card.dataset.productId === current.product.id);
  (restoreFocus?.isConnected ? restoreFocus : replacementCard || current.card).focus?.({ preventScroll: true });
}

async function addToCart(product, buyNow = false) {
  const user = auth.currentUser;
  if (!user) { location.href = "login.html"; return; }
  try {
    const latest = await getDoc(doc(db, "products", product.id));
    const current = latest.exists() ? latest.data() : null;
    const stock = Number(current?.stock ?? 0);
    if (stock < 1) { showToast("Insufficient stock available.", "error"); return; }
    const cartRef = doc(db, "carts", user.uid);
    const cartSnap = await getDoc(cartRef);
    const items = cartSnap.exists() ? cartSnap.data().items || [] : [];
    const existing = items.find((item) => item.productId === product.id);
    if (existing) {
      if (existing.quantity + 1 > stock) { showToast("Insufficient stock available.", "error"); return; }
      existing.quantity += 1;
    } else {
      items.push({ productId: product.id, name: current.name, price: current.discountPrice || current.price, image: productImages(current)[0] || "", quantity: 1, stock });
    }
    await setDoc(cartRef, { items, updatedAt: serverTimestamp() });
    const badge = document.getElementById("cartBadge");
    if (badge) badge.textContent = items.reduce((sum, item) => sum + item.quantity, 0);
    if (!buyNow) document.dispatchEvent(new CustomEvent("electromart:cart-added", { detail: {
      source: active?.dialog.querySelector(".qv-main-image"), image: productImages(product)[0] || ""
    } }));
    if (buyNow) location.href = "checkout.html";
    else showToast("Added to cart!", "success");
  } catch { showToast("Failed to update cart.", "error"); }
}

export function initQuickView(productLookup) {
  getProduct = productLookup;
  // Native link/image dragging can navigate on release, even after the hold is cancelled.
  document.querySelectorAll('.product-card a, .product-card img').forEach((element) => { element.draggable = false; });
  document.addEventListener("pointerdown", (event) => {
    if (active && event.target.closest('.qv-dialog')) {
      if (event.target.closest('.qv-reviews-mount, input, textarea, select, button, a')) return;
      modalGesture = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, gallery: Boolean(event.target.closest('.qv-gallery')) };
    }
    const card = event.target.closest(".product-card[data-product-id]");
    if (!card || active || event.button !== 0 || event.target.closest("button, input, select, .product-card-info, .em-card-reviews, .em-rv-modal-overlay")) return;
    const id = card.dataset.productId;
    const product = getProduct(id);
    if (!product) return;
    lastPointerDown = { x: event.clientX, y: event.clientY };
    press = { card, x: event.clientX, y: event.clientY, pointerId: event.pointerId, opened: false, timer: null };
    card.classList.add("is-pressing");
    press.timer = setTimeout(() => {
      if (!press) return;
      press.opened = true;
      suppressClick = true;
      card.classList.remove("is-pressing");
      openPreview(card, product);
    }, HOLD_MS);
  });
  document.addEventListener("pointermove", (event) => {
    if (press?.pointerId !== event.pointerId) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_LIMIT) cancelPress(true);
  });
  document.addEventListener("pointerup", (event) => {
    if (active && modalGesture?.pointerId === event.pointerId) {
      const dx = event.clientX - modalGesture.x;
      const dy = event.clientY - modalGesture.y;
      if (modalGesture.gallery && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) showImage(imageIndex + (dx < 0 ? 1 : -1));
      else if (dy > 90 && Math.abs(dy) > Math.abs(dx) && active.dialog.scrollTop === 0) closePreview();
      modalGesture = null;
    }
    const moved = press?.pointerId === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > MOVE_LIMIT;
    cancelPress(moved);
    if (suppressClick) armSuppressionTimeout(800);
    const pending = lastPointerDown;
    setTimeout(() => { if (lastPointerDown === pending) lastPointerDown = null; }, 800);
  }, true);
  document.addEventListener("pointercancel", () => {
    modalGesture = null;
    cancelPress(true);
    if (suppressClick) armSuppressionTimeout(800);
    lastPointerDown = null;
  }, true);
  document.addEventListener("scroll", () => { if (press) cancelPress(true); }, true);
  document.addEventListener("contextmenu", (event) => { if (event.target.closest(".product-card")) event.preventDefault(); });
  document.addEventListener("dragstart", (event) => {
    if (!event.target.closest(".product-card")) return;
    event.preventDefault();
    cancelPress(true);
    suppressClick = true;
    armSuppressionTimeout(3000);
  });
  document.addEventListener("click", (event) => {
    if (lastPointerDown) {
      const moved = Math.hypot(event.clientX - lastPointerDown.x, event.clientY - lastPointerDown.y) > MOVE_LIMIT;
      lastPointerDown = null;
      if (moved) {
        suppressClick = false;
        clearTimeout(suppressionTimer);
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
    }
    if (suppressClick) { event.preventDefault(); event.stopImmediatePropagation(); suppressClick = false; clearTimeout(suppressionTimer); return; }
    const quickButton = event.target.closest("[data-quick-view]");
    if (quickButton) { event.preventDefault(); openPreview(quickButton.closest(".product-card"), getProduct(quickButton.dataset.quickView)); return; }
    if (active) {
      const target = event.target;
      if (target === active.overlay || target.closest("[data-qv-close]")) { closePreview(); return; }
      if (target.closest("[data-qv-prev]")) showImage(imageIndex - 1);
      if (target.closest("[data-qv-next]")) showImage(imageIndex + 1);
      if (target.closest("[data-qv-image]")) showImage(Number(target.closest("[data-qv-image]").dataset.qvImage));
      if (target.closest("[data-qv-cart]")) addToCart(active.product);
      if (target.closest("[data-qv-buy]")) addToCart(active.product, true);
      if (target.closest("[data-qv-wishlist]")) {
        const button = target.closest("[data-qv-wishlist]");
        const saved = button.getAttribute("aria-pressed") !== "true";
        button.setAttribute("aria-pressed", String(saved));
        button.textContent = saved ? "♥ Saved" : "♡ Wishlist";
      }
      if (target.closest("[data-qv-share]")) {
        const url = new URL(`product-details.html?id=${encodeURIComponent(active.product.id)}`, location.href).href;
        if (navigator.share) navigator.share({ title: active.product.name, url }).catch(() => {});
        else navigator.clipboard?.writeText(url).then(() => showToast("Product link copied.", "success")).catch(() => showToast("Unable to copy product link.", "error"));
      }
      return;
    }
    const card = event.target.closest(".product-card[data-product-id]");
    if (card && !event.target.closest("a, button, input, select, .product-card-info, .em-card-reviews, .em-rv-modal-overlay")) {
      location.href = `product-details.html?id=${encodeURIComponent(card.dataset.productId)}`;
    }
  }, true);
  document.addEventListener("keydown", (event) => {
    if (!active && event.key === "Enter" && document.activeElement?.matches(".product-card[data-product-id]")) {
      location.href = `product-details.html?id=${encodeURIComponent(document.activeElement.dataset.productId)}`;
      return;
    }
    if (!active) return;
    if (event.target?.matches("input, textarea, select")) {
      if (event.key === "Escape") { event.preventDefault(); closePreview(); }
      return;
    }
    if (event.key === "Escape") { event.preventDefault(); closePreview(); }
    if (event.key === "ArrowLeft") showImage(imageIndex - 1);
    if (event.key === "ArrowRight") showImage(imageIndex + 1);
    if (event.key === "Tab") {
      const items = focusable();
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener("popstate", () => {
    if (active) {
      active.historyPushed = false;
      closePreview(true);
    }
  });
}

function armSuppressionTimeout(ms) {
  clearTimeout(suppressionTimer);
  suppressionTimer = setTimeout(() => { suppressClick = false; }, ms);
}

function cancelPress(shouldSuppress = false) {
  if (!press) return;
  if (press.opened || shouldSuppress) {
    suppressClick = true;
    armSuppressionTimeout(3000);
  }
  clearTimeout(press.timer);
  press.card.classList.remove("is-pressing");
  press = null;
}
