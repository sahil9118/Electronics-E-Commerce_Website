import { db } from "./firebase-config.js";
import { escapeHtml } from "./escape.js";
import {
  franchiseBadgeHtml,
  renderCardInfoAndReviews,
  initProductReviewsModal,
  computeReviewStats,
  getReviewsForProduct
} from "./product-info-reviews.js?v=20270101-pol1";
import { initQuickView } from "./quick-view.js?v=20270101-pol1";
import { collection, getDocs, onSnapshot } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

let allProducts = [];

function getQueryParams() {
  const params = new URLSearchParams(window.location.search);
  return {
    category: params.get("category") || "",
    search: params.get("search") || ""
  };
}

const FALLBACK_IMG =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" rx="8" fill="#F1F5F9"/><text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle" fill="#94A3B8" font-family="Arial" font-size="14">ElectroMart</text></svg>`
  );

function renderProducts(products) {
  const grid = document.getElementById("productsGrid");
  const countEl = document.getElementById("resultsCount");
  if (!grid) return;

  if (countEl) countEl.textContent = `${products.length} product${products.length === 1 ? "" : "s"} found`;

  if (products.length === 0) {
    grid.innerHTML = `<p style="color:var(--text-muted);grid-column:1/-1;padding:2rem 0;">No products match your filters.</p>`;
    return;
  }

  grid.innerHTML = products
    .map((p) => {
      const price = Number(p.price || 0);
      const discountPrice = Number(p.discountPrice || 0);
      const hasDiscount = discountPrice > 0 && discountPrice < price;
      const finalPrice = hasDiscount ? discountPrice : price;
      const discountPct = hasDiscount ? Math.round(((price - discountPrice) / price) * 100) : 0;
      const stock = Number(p.stock ?? 0);
      const revStats = computeReviewStats(getReviewsForProduct(p.id));

      return `
      <div class="product-card" data-product-id="${escapeHtml(p.id)}" tabindex="0">
        ${hasDiscount ? `<span class="discount-badge">${discountPct}% OFF</span>` : ""}
        <a href="product-details.html?id=${encodeURIComponent(p.id)}" class="product-img-wrap" draggable="false">
          <img src="${escapeHtml((Array.isArray(p.images) && p.images[0]) || p.image || FALLBACK_IMG)}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt="${escapeHtml(p.imageAlt || p.name)}" loading="lazy" draggable="false" />
        </a>
        <div class="product-brand" style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;">
          <span>${escapeHtml(p.brand || p.category || "Electronics")}</span>
          ${franchiseBadgeHtml(p)}
        </div>
        <a href="product-details.html?id=${encodeURIComponent(p.id)}" class="product-title" draggable="false">${escapeHtml(p.name)}</a>
        <div class="product-price-row">
          <span class="price-current">₹${finalPrice.toLocaleString("en-IN")}</span>
          ${hasDiscount ? `<span class="price-original">₹${price.toLocaleString("en-IN")}</span><span class="price-off">${discountPct}% off</span>` : ""}
        </div>
        ${revStats.total > 0 ? `<span class="product-rating">${revStats.average.toFixed(1)} ★</span>` : ""}
        <div class="product-actions" style="margin-top:0.45rem;">
          <a href="product-details.html?id=${encodeURIComponent(p.id)}" class="btn btn-primary" draggable="false">View Details</a>
        </div>
        <div class="em-hold-hint">Long-press for details &amp; reviews</div>
        <button type="button" class="em-wish-btn" data-em-wish="${escapeHtml(p.id)}" aria-label="Save ${escapeHtml(p.name)} to wishlist" aria-pressed="false" title="Wishlist">♡</button>
        <button type="button" class="quick-view-trigger" data-quick-view="${escapeHtml(p.id)}" aria-label="Quick view ${escapeHtml(p.name)}">Quick view</button>
      </div>`;
    })
    .join("");
}

initQuickView((id) => allProducts.find((product) => product.id === id));
initProductReviewsModal((id) => allProducts.find((product) => product.id === id));

function applyFilters() {
  const selectedCat = document.querySelector('input[name="categoryFilter"]:checked')?.value || "";
  const selectedBrand = document.getElementById("brandFilter")?.value || "";
  const maxPrice = Number(document.getElementById("maxPriceFilter")?.value || 0);
  const sortBy = document.getElementById("sortSelect")?.value || "newest";
  const { search } = getQueryParams();

  let filtered = allProducts.filter((p) => p.active !== false);

  if (selectedCat) {
    filtered = filtered.filter((p) => (p.category || "").toLowerCase() === selectedCat.toLowerCase());
  }
  if (selectedBrand) {
    filtered = filtered.filter((p) => (p.brand || "").toLowerCase() === selectedBrand.toLowerCase());
  }
  if (maxPrice > 0) {
    filtered = filtered.filter((p) => (p.discountPrice || p.price || 0) <= maxPrice);
  }
  if (search) {
    const q = search.toLowerCase();
    filtered = filtered.filter(
      (p) =>
        (p.name || "").toLowerCase().includes(q) ||
        (p.category || "").toLowerCase().includes(q) ||
        (p.brand || "").toLowerCase().includes(q)
    );
  }

  if (sortBy === "price-asc") {
    filtered.sort((a, b) => (a.discountPrice || a.price || 0) - (b.discountPrice || b.price || 0));
  } else if (sortBy === "price-desc") {
    filtered.sort((a, b) => (b.discountPrice || b.price || 0) - (a.discountPrice || a.price || 0));
  }

  renderProducts(filtered);
}

async function initProductsPage() {
  const { category, search } = getQueryParams();
  const titleEl = document.getElementById("pageTitle");
  if (titleEl) {
    if (search) titleEl.textContent = `Search results for "${search}"`;
    else if (category) titleEl.textContent = category;
  }

  try {
    const snap = await getDocs(collection(db, "products"));
    allProducts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));

    // Populate category radio buttons
    const categories = [...new Set(allProducts.map((p) => p.category).filter(Boolean))];
    const catContainer = document.getElementById("categoryFilterList");
    if (catContainer) {
      catContainer.innerHTML =
        `<label class="filter-option"><input type="radio" name="categoryFilter" value="" ${!category ? "checked" : ""} /> All Categories</label>` +
        categories
          .map(
            (c) =>
              `<label class="filter-option"><input type="radio" name="categoryFilter" value="${escapeHtml(c)}" ${
                category.toLowerCase() === c.toLowerCase() ? "checked" : ""
              } /> ${escapeHtml(c)}</label>`
          )
          .join("");
    }

    // Populate brand dropdown
    const brands = [...new Set(allProducts.map((p) => p.brand).filter(Boolean))];
    const brandSelect = document.getElementById("brandFilter");
    if (brandSelect) {
      brandSelect.innerHTML =
        `<option value="">All Brands</option>` + brands.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join("");
    }

    applyFilters();

    document.querySelectorAll('input[name="categoryFilter"]').forEach((el) => el.addEventListener("change", applyFilters));
    document.getElementById("brandFilter")?.addEventListener("change", applyFilters);
    document.getElementById("maxPriceFilter")?.addEventListener("change", applyFilters);
    document.getElementById("sortSelect")?.addEventListener("change", applyFilters);
    onSnapshot(collection(db, "products"), (updated) => {
      allProducts = updated.docs.map((d) => ({ id: d.id, ...d.data() }));
      applyFilters();
    });
  } catch {
    const grid = document.getElementById("productsGrid");
    if (grid) grid.innerHTML = `<p style="color:var(--text-muted);">Unable to load products. Check Firebase configuration.</p>`;
  }
}

document.addEventListener("DOMContentLoaded", initProductsPage);
document.getElementById("toggleFiltersBtn")?.addEventListener("click", (event) => {
  const sidebar = document.getElementById("productsFilters");
  const open = sidebar?.classList.toggle("is-open") || false;
  event.currentTarget.setAttribute("aria-expanded", String(open));
});
