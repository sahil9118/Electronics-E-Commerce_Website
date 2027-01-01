import { auth, db } from "./firebase-config.js";
import { escapeHtml } from "./escape.js";
import { showToast } from "./navbar.js?v=20261231-align1";
import {
  franchiseBadgeHtml,
  extractWarranty,
  extractKeyFeatures,
  renderStarsSvg,
  computeReviewStats,
  getReviewsForProduct,
  subscribeToReviews,
  mountReviewsController
} from "./product-info-reviews.js?v=20270101-pol1";
import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const params = new URLSearchParams(window.location.search);
const productId = params.get("id");
let currentProduct = null;
let unmountReviews = null;
let unsubscribeStats = null;

function renderTopRatingBadge() {
  const el = document.getElementById("pdRatingSummary");
  if (!el || !currentProduct) return;
  const stats = computeReviewStats(getReviewsForProduct(currentProduct.id));
  el.innerHTML = `
    <a href="#productReviewsSection" style="display:inline-flex;align-items:center;gap:0.45rem;text-decoration:none;">
      ${renderStarsSvg(stats.average, 16)}
      <strong style="color:#0f172a;font-size:0.92rem;">${stats.total > 0 ? stats.average.toFixed(1) : "0.0"}</strong>
      <span style="color:#2563eb;font-size:0.86rem;font-weight:600;">(${stats.total} ${stats.total === 1 ? "review" : "reviews"})</span>
    </a>
  `;
}

async function loadProductDetails() {
  const container = document.getElementById("productDetailsContainer");
  if (!productId || !container) {
    if (container) container.innerHTML = `<p>Product not found.</p>`;
    return;
  }

  try {
    const snap = await getDoc(doc(db, "products", productId));
    if (snap.exists() && snap.data().active !== false) {
      currentProduct = { id: snap.id, ...snap.data() };
    } else {
      container.innerHTML = `<p>Product not found.</p>`;
      return;
    }

    // Record in Recently Viewed (localStorage)
    try {
      const prev = JSON.parse(localStorage.getItem("em_recent_products") || "[]").filter(
        (id) => id !== currentProduct.id
      );
      prev.unshift(currentProduct.id);
      localStorage.setItem("em_recent_products", JSON.stringify(prev.slice(0, 8)));
    } catch {
      // Ignore storage errors
    }

    const price = Number(currentProduct.price || 0);
    const discountPrice = Number(currentProduct.discountPrice || 0);
    const hasDiscount = discountPrice > 0 && discountPrice < price;
    const finalPrice = hasDiscount ? discountPrice : price;
    const discountPct = hasDiscount ? Math.round(((price - discountPrice) / price) * 100) : 0;
    const stock = Number(currentProduct.stock ?? 0);
    const images = currentProduct.images?.length
      ? currentProduct.images
      : currentProduct.image
        ? [currentProduct.image]
        : ["https://via.placeholder.com/400x350?text=Electronics"];
    const warranty = extractWarranty(currentProduct);
    const keyFeatures = extractKeyFeatures(currentProduct, 5);

    const specEntries = currentProduct.specifications && typeof currentProduct.specifications === "object"
      ? Object.entries(currentProduct.specifications).filter(([, v]) => v != null && String(v).trim())
      : [];
    const specsRows = specEntries.length
      ? specEntries.map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(v)}</td></tr>`).join("")
      : `<tr><th>Brand</th><td>${escapeHtml(currentProduct.brand || "—")}</td></tr>
         <tr><th>Category</th><td>${escapeHtml(currentProduct.category || "—")}</td></tr>
         ${currentProduct.sku ? `<tr><th>SKU</th><td>${escapeHtml(currentProduct.sku)}</td></tr>` : ""}`;

    container.innerHTML = `
      <div class="details-grid">
        <div>
          <div class="gallery-main">
            <img id="mainGalleryImg" src="${escapeHtml(images[0])}" alt="${escapeHtml(currentProduct.imageAlt || currentProduct.name)}" />
          </div>
          <div class="gallery-thumbs">
            ${images
              .map(
                (img, idx) =>
                  `<img src="${escapeHtml(img)}" class="${idx === 0 ? "active" : ""}" data-thumb-src="${escapeHtml(img)}" alt="${escapeHtml(currentProduct.imageAlt || currentProduct.name)} thumbnail" />`
              )
              .join("")}
          </div>
        </div>

        <div>
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;font-size:0.85rem;color:var(--secondary);font-weight:600;margin-bottom:0.35rem;">
            <span>${escapeHtml(currentProduct.category || "Electronics")} &bull; ${escapeHtml(currentProduct.brand || "Brand")}</span>
            ${franchiseBadgeHtml(currentProduct)}
          </div>
          <h1 style="font-size:1.75rem;color:var(--primary);margin-bottom:0.5rem;">${escapeHtml(currentProduct.name)}</h1>
          <div id="pdRatingSummary" style="margin-bottom:0.85rem;"></div>

          <div class="product-price-row" style="margin-bottom:0.8rem;gap:0.65rem;">
            <span class="price-current" style="font-size:1.75rem;">₹${finalPrice.toLocaleString("en-IN")}</span>
            ${hasDiscount ? `<span class="price-original" style="font-size:1.05rem;">₹${price.toLocaleString("en-IN")}</span><span class="price-off" style="font-size:0.9rem;font-weight:800;">${discountPct}% OFF</span>` : ""}
          </div>

          <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;margin-bottom:0.95rem;">
            <p id="productStockStatus" style="margin:0;font-weight:700;color:${stock > 0 ? "var(--success)" : "var(--danger)"};">
              ${stock > 0 ? `In Stock (${stock} available)` : "Out of Stock"}
            </p>
            ${warranty ? `<span class="em-pd-warranty" style="margin:0;">🛡 Warranty: ${escapeHtml(warranty)}</span>` : ""}
          </div>

          ${currentProduct.description ? `<p style="color:#475569;line-height:1.6;margin-bottom:1rem;">${escapeHtml(currentProduct.description)}</p>` : ""}

          ${
            keyFeatures.length
              ? `<div class="em-pd-features">
                  <h3>Key Features</h3>
                  <ul>${keyFeatures.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>
                </div>`
              : ""
          }

          <div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:1.5rem;flex-wrap:wrap;">
            <label style="font-weight:600;">Qty:</label>
            <input type="number" id="qtyInput" value="1" min="1" max="${Math.max(stock, 1)}" style="width:70px;padding:0.5rem;border:1px solid var(--border);border-radius:6px;" ${stock <= 0 ? "disabled" : ""} />
            <button id="addToCartBtn" class="btn btn-primary" ${stock <= 0 ? "disabled" : ""}>Add to Cart</button>
            <button id="buyNowBtn" class="btn btn-accent" ${stock <= 0 ? "disabled" : ""}>Buy Now</button>
          </div>

          <h3 style="font-size:1.05rem;margin-bottom:0.5rem;">Specifications</h3>
          <table class="specs-table">${specsRows}</table>
        </div>
      </div>
    `;

    container.querySelectorAll("[data-thumb-src]").forEach((thumb) => {
      thumb.addEventListener("click", () => {
        const main = document.getElementById("mainGalleryImg");
        if (main) main.src = thumb.dataset.thumbSrc;
        container.querySelectorAll("[data-thumb-src]").forEach((i) => i.classList.remove("active"));
        thumb.classList.add("active");
      });
    });

    document.getElementById("addToCartBtn")?.addEventListener("click", () => handleAddToCart(false));
    document.getElementById("buyNowBtn")?.addEventListener("click", () => handleAddToCart(true));

    // Mount full Customer Ratings & Reviews section
    const reviewsSection = document.getElementById("productReviewsSection");
    unmountReviews?.();
    if (reviewsSection) {
      unmountReviews = mountReviewsController(reviewsSection, currentProduct, { showAllDefault: true });
    }
    unsubscribeStats?.();
    unsubscribeStats = subscribeToReviews(renderTopRatingBadge);
    renderTopRatingBadge();

    onSnapshot(doc(db, "products", productId), (updated) => {
      if (!updated.exists()) return;
      currentProduct = { id: updated.id, ...updated.data() };
      if (currentProduct.active === false) {
        container.innerHTML = `<p>Product not found.</p>`;
        return;
      }
      if (!container.querySelector(".details-grid")) {
        window.location.reload();
        return;
      }
      const available = Number(currentProduct.stock ?? 0);
      const status = document.getElementById("productStockStatus");
      if (status) {
        status.textContent = available > 0 ? `In Stock (${available} available)` : "Out of Stock";
        status.style.color = available > 0 ? "var(--success)" : "var(--danger)";
      }
      const qtyInput = document.getElementById("qtyInput");
      if (qtyInput) {
        qtyInput.max = String(Math.max(available, 1));
        qtyInput.disabled = available <= 0;
        if (Number(qtyInput.value) > available && available > 0) qtyInput.value = String(available);
      }
      for (const id of ["addToCartBtn", "buyNowBtn"]) {
        const button = document.getElementById(id);
        if (button) button.disabled = available <= 0;
      }
    });
  } catch {
    container.innerHTML = `<p>Error loading product details.</p>`;
  }
}

async function handleAddToCart(redirectToCheckout = false) {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please login to continue.", "warning");
    return (window.location.href = "login.html");
  }

  const qty = Math.max(1, Number(document.getElementById("qtyInput")?.value || 1));
  const stock = Number(currentProduct.stock ?? 0);
  if (qty > stock) {
    return showToast("Insufficient stock available.", "error");
  }

  try {
    const cartRef = doc(db, "carts", user.uid);
    const cartSnap = await getDoc(cartRef);
    const items = cartSnap.exists() ? cartSnap.data().items || [] : [];
    const existing = items.find((i) => i.productId === currentProduct.id);

    if (existing) {
      if (existing.quantity + qty > stock) {
        return showToast("Insufficient stock available.", "error");
      }
      existing.quantity += qty;
    } else {
      items.push({
        productId: currentProduct.id,
        name: currentProduct.name,
        price: currentProduct.discountPrice || currentProduct.price,
        image: currentProduct.images?.[0] || currentProduct.image || "",
        quantity: qty,
        stock
      });
    }

    await setDoc(cartRef, { items, updatedAt: serverTimestamp() });
    const badge = document.getElementById("cartBadge");
    if (badge) badge.textContent = items.reduce((s, i) => s + i.quantity, 0);

    if (!redirectToCheckout) {
      document.dispatchEvent(
        new CustomEvent("electromart:cart-added", {
          detail: {
            source: document.getElementById("mainGalleryImg") || document.getElementById("addToCartBtn"),
            image: currentProduct.images?.[0] || currentProduct.image || ""
          }
        })
      );
    }

    if (redirectToCheckout) {
      window.location.href = "checkout.html";
      return;
    }
    showToast("Added to cart!", "success");
  } catch {
    showToast("Failed to update cart.", "error");
  }
}

document.addEventListener("DOMContentLoaded", loadProductDetails);
