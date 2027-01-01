import { auth, db } from "./firebase-config.js";
import { escapeHtml } from "./escape.js";
import {
  franchiseBadgeHtml,
  renderCardInfoAndReviews,
  initProductReviewsModal,
  computeReviewStats,
  getReviewsForProduct
} from "./product-info-reviews.js?v=20270101-pol1";
import { initQuickView } from "./quick-view.js?v=20270101-pol1";
import { showToast } from "./navbar.js?v=20261231-align1";
import {
  collection,
  getDocs,
  onSnapshot,
  doc,
  getDoc,
  setDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const DEFAULT_CATEGORIES = [
  { name: "Smartphones", image: "assets/images/categories/smartphones.webp" },
  { name: "Laptops", image: "assets/images/categories/laptops.webp" },
  { name: "Smart Watches", image: "assets/images/categories/smart-watches.webp" },
  { name: "Headphones", image: "assets/images/categories/headphones.webp" },
  { name: "Televisions", image: "assets/images/categories/televisions.webp" },
  { name: "Cameras", image: "assets/images/categories/cameras.webp" },
  { name: "Gaming Accessories", image: "assets/images/categories/gaming-accessories.webp" },
  { name: "Speakers", image: "assets/images/categories/speakers.webp" }
];

let productMap = {};
let categoryRecords = DEFAULT_CATEGORIES;

function renderCategories(categories, products = []) {
  const grid = document.getElementById("categoryGrid");
  if (!grid) return;

  const ordered = [...categories];
  const known = new Set(ordered.map((cat) => String(cat.name || "").toLowerCase()));
  for (const product of products) {
    const name = String(product.category || "").trim();
    if (!name || known.has(name.toLowerCase()) || product.active === false) continue;
    ordered.push({ name });
    known.add(name.toLowerCase());
  }

  grid.innerHTML = ordered
    .map((cat) => {
      const categoryName = String(cat.name || "");
      const matchedDefault = DEFAULT_CATEGORIES.find(
        (d) => d.name.toLowerCase() === categoryName.toLowerCase()
      );
      const product = products.find((p) => p.active !== false && String(p.category || "").toLowerCase() === categoryName.toLowerCase() && (p.images?.[0] || p.image));
      const productImage = product?.images?.[0] || product?.image || "";
      const rawImgUrl = cat.image || matchedDefault?.image || productImage;
      // Display full-bleed circle crops for Unsplash fillmax URLs without altering Firestore data.
      // Use local TV thumbnail fallback for the mismatched floral Unsplash photo.
      const isMismatchedTv = categoryName.toLowerCase() === "televisions" && typeof rawImgUrl === "string" && rawImgUrl.includes("photo-1774915506921-905602b5bd08");
      const imgUrl = isMismatchedTv
        ? (matchedDefault?.image || productImage)
        : (typeof rawImgUrl === "string" && rawImgUrl.includes("images.unsplash.com/")
          ? rawImgUrl.replace("fit=fillmax&w=800&h=800&fill-color=ffffff", "fit=crop&w=320&h=320")
          : rawImgUrl);
      const fallbackUrl = matchedDefault?.image || productImage;
      const visual = imgUrl
        ? `<span class="category-image"><img src="${escapeHtml(imgUrl)}" data-fallback="${escapeHtml(fallbackUrl)}" alt="${escapeHtml(categoryName)} products" loading="lazy" width="84" height="84" /></span>`
        : `<span class="category-image category-image-empty" aria-hidden="true"></span>`;
      return `
      <a href="products.html?category=${encodeURIComponent(categoryName)}" class="category-card">
        ${visual}
        <h3>${escapeHtml(categoryName)}</h3>
      </a>`;
    })
    .join("");
}

const FALLBACK_IMG =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" rx="8" fill="#F1F5F9"/><text x="50%" y="52%" dominant-baseline="middle" text-anchor="middle" fill="#94A3B8" font-family="Arial" font-size="14">ElectroMart</text></svg>`
  );

function createProductCard(product) {
  productMap[product.id] = product;
  const price = Number(product.price || 0);
  const discountPrice = Number(product.discountPrice || 0);
  const hasDiscount = discountPrice > 0 && discountPrice < price;
  const finalPrice = hasDiscount ? discountPrice : price;
  const discountPct = hasDiscount ? Math.round(((price - discountPrice) / price) * 100) : 0;
  const revStats = computeReviewStats(getReviewsForProduct(product.id));
  const imgUrl = (Array.isArray(product.images) && product.images[0]) || product.image || FALLBACK_IMG;
  const stock = Number(product.stock ?? 0);
  const badgeText = hasDiscount
    ? `${discountPct}% OFF`
    : product.bestSeller
      ? "BESTSELLER"
      : product.featured
        ? "TOP PICK"
        : "";

  return `
    <div class="product-card" data-product-id="${escapeHtml(product.id)}" tabindex="0">
      ${badgeText ? `<span class="discount-badge" style="background:${hasDiscount ? "var(--success)" : "#2563EB"};">${badgeText}</span>` : ""}
      <a href="product-details.html?id=${encodeURIComponent(product.id)}" class="product-img-wrap" draggable="false">
        <img src="${escapeHtml(imgUrl)}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt="${escapeHtml(product.imageAlt || product.name)}" loading="lazy" draggable="false" />
      </a>
      <div class="product-brand" style="display:flex;align-items:center;justify-content:space-between;gap:0.4rem;">
        <span>${escapeHtml(product.brand || product.category || "Electronics")}</span>
        ${franchiseBadgeHtml(product)}
      </div>
      <a href="product-details.html?id=${encodeURIComponent(product.id)}" class="product-title" draggable="false">${escapeHtml(product.name)}</a>
      <div class="product-price-row">
        <span class="price-current">₹${finalPrice.toLocaleString("en-IN")}</span>
        ${hasDiscount ? `<span class="price-original">₹${price.toLocaleString("en-IN")}</span><span class="price-off">${discountPct}% off</span>` : ""}
      </div>
      ${revStats.total > 0 ? `<span class="product-rating">${revStats.average.toFixed(1)} ★</span>` : ""}
      <div class="product-actions" style="margin-top:0.45rem;">
        <button type="button" class="btn btn-accent" data-add-product="${escapeHtml(product.id)}" ${stock <= 0 ? "disabled" : ""}>${stock <= 0 ? "Out of Stock" : "Add to Cart"}</button>
        <a href="product-details.html?id=${encodeURIComponent(product.id)}" class="btn btn-outline" draggable="false">View</a>
      </div>
      <div class="em-hold-hint">Long-press for details &amp; reviews</div>
      <button type="button" class="em-wish-btn" data-em-wish="${escapeHtml(product.id)}" aria-label="Save ${escapeHtml(product.name)} to wishlist" aria-pressed="false" title="Wishlist">♡</button>
      <button type="button" class="quick-view-trigger" data-quick-view="${escapeHtml(product.id)}" aria-label="Quick view ${escapeHtml(product.name)}">Quick view</button>
    </div>
  `;
}

window.quickAddToCart = async (productId, sourceButton = null) => {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please login to add items to your cart.", "warning");
    return (window.location.href = "login.html");
  }
  const product = productMap[productId];
  if (!product) return;
  const productSnap = await getDoc(doc(db, "products", productId));
  const stock = productSnap.exists() ? Number(productSnap.data().stock ?? 0) : 0;
  if (stock <= 0) {
    return showToast("Insufficient stock available.", "error");
  }

  try {
    const cartRef = doc(db, "carts", user.uid);
    const cartSnap = await getDoc(cartRef);
    const items = cartSnap.exists() ? cartSnap.data().items || [] : [];
    const existing = items.find((i) => i.productId === product.id);
    if (existing) {
      if (existing.quantity + 1 > stock) {
        return showToast("Insufficient stock available.", "error");
      }
      existing.quantity += 1;
    } else {
      items.push({
        productId: product.id,
        name: product.name,
        price: product.discountPrice || product.price,
        image: product.images?.[0] || "",
        quantity: 1,
        stock
      });
    }
    await setDoc(cartRef, { items, updatedAt: serverTimestamp() });
    const badge = document.getElementById("cartBadge");
    if (badge) {
      badge.textContent = items.reduce((s, i) => s + i.quantity, 0);
    }
    document.dispatchEvent(new CustomEvent("electromart:cart-added", { detail: {
      source: sourceButton?.closest(".product-card")?.querySelector(".product-img-wrap img") || sourceButton,
      image: product.images?.[0] || product.image || ""
    } }));
    showToast("Added to cart!", "success");
  } catch {
    showToast("Failed to update cart.", "error");
  }
};

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-add-product]");
  if (button) window.quickAddToCart(button.dataset.addProduct, button);
});

initQuickView((id) => productMap[id]);
initProductReviewsModal((id) => productMap[id]);

async function loadHomeData() {
  // Load Categories
  try {
    const catSnap = await getDocs(collection(db, "categories"));
    categoryRecords = catSnap.empty ? DEFAULT_CATEGORIES : catSnap.docs.map((d) => d.data());
    renderCategories(categoryRecords);
  } catch {
    renderCategories(DEFAULT_CATEGORIES);
  }

  const featuredGrid = document.getElementById("featuredProductsGrid");
  const latestGrid = document.getElementById("latestProductsGrid");

  try {
    onSnapshot(collection(db, "products"), (snap) => {
    const allProducts = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((p) => p.active !== false);
    renderCategories(categoryRecords, allProducts);

    if (allProducts.length === 0) {
      const emptyMsg = `<p style="color:var(--text-muted);grid-column:1/-1;padding:1.5rem 0;">No products available yet.</p>`;
      if (featuredGrid) featuredGrid.innerHTML = emptyMsg;
      if (latestGrid) latestGrid.innerHTML = emptyMsg;
      return;
    }

    const featuredPool = allProducts.filter((p) => p.featured);
    const featured = (featuredPool.length >= 5 ? featuredPool : allProducts).slice(0, 5);
    const featuredIds = new Set(featured.map((p) => p.id));
    if (featuredGrid) {
      featuredGrid.innerHTML = featured.map(createProductCard).join("");
    }

    const latestPool = allProducts.filter((p) => !featuredIds.has(p.id) && !p.franchiseId && !p.franchiseCode);
    const latestItems = (latestPool.length >= 5 ? latestPool : allProducts.filter((p) => !featuredIds.has(p.id))).slice(0, 5);
    if (latestGrid) {
      latestGrid.innerHTML = (latestItems.length ? latestItems : allProducts.slice(0, 5)).map(createProductCard).join("");
    }

    // Franchise Partner Products Showcase
    const franchiseItems = allProducts.filter((p) => p.franchiseId || p.franchiseCode);
    const franchiseSec = document.getElementById("franchiseProductsSection");
    const franchiseGrid = document.getElementById("franchiseProductsGrid");
    if (franchiseSec && franchiseGrid && franchiseItems.length > 0) {
      franchiseGrid.innerHTML = franchiseItems.map(createProductCard).join("");
      franchiseSec.style.display = "block";
    }

    // Category Showcase Sections (5 cards = 1 full desktop row)
    const renderShowcase = (sectionId, gridId, filterFn) => {
      const items = allProducts.filter(filterFn).slice(0, 5);
      if (items.length > 0) {
        const sec = document.getElementById(sectionId);
        const grid = document.getElementById(gridId);
        if (sec && grid) {
          grid.innerHTML = items.map(createProductCard).join("");
          sec.style.display = "block";
        }
      }
    };

    renderShowcase("smartphonesSection", "smartphonesGrid", (p) =>
      (p.category || "").toLowerCase().includes("smartphone")
    );
    renderShowcase("laptopsSection", "laptopsGrid", (p) =>
      (p.category || "").toLowerCase().includes("laptop") || (p.category || "").toLowerCase().includes("computer")
    );
    renderShowcase("audioSection", "audioGrid", (p) =>
      ["headphone", "earbud", "audio"].some((k) => (p.category || "").toLowerCase().includes(k))
    );
    renderShowcase("watchesSection", "watchesGrid", (p) =>
      (p.category || "").toLowerCase().includes("watch")
    );
    renderShowcase("gamingSection", "gamingGrid", (p) =>
      (p.category || "").toLowerCase().includes("gaming")
    );
    renderShowcase("tvsSection", "tvsGrid", (p) =>
      (p.category || "").toLowerCase().includes("television") || (p.category || "").toLowerCase() === "tv"
    );
    renderShowcase("camerasSection", "camerasGrid", (p) =>
      (p.category || "").toLowerCase().includes("camera")
    );
    renderShowcase("speakersSection", "speakersGrid", (p) =>
      (p.category || "").toLowerCase().includes("speaker")
    );

    // Recently Viewed Products
    try {
      const recentIds = JSON.parse(localStorage.getItem("em_recent_products") || "[]");
      const recentItems = recentIds
        .map((id) => allProducts.find((p) => p.id === id))
        .filter(Boolean)
        .slice(0, 4);
      if (recentItems.length > 0) {
        const sec = document.getElementById("recentlyViewedSection");
        const grid = document.getElementById("recentlyViewedGrid");
        if (sec && grid) {
          grid.innerHTML = recentItems.map(createProductCard).join("");
          sec.style.display = "block";
        }
      }
    } catch {
      // Ignore localStorage errors
    }
    }, () => {
    const emptyMsg = `<p style="color:var(--text-muted);grid-column:1/-1;padding:1.5rem 0;">Unable to load products. Please try again.</p>`;
    if (featuredGrid) featuredGrid.innerHTML = emptyMsg;
    if (latestGrid) latestGrid.innerHTML = emptyMsg;
    });
  } catch {
    // Category loading can fail independently of product updates.
  }
}

function initScrollReveal() {
  // Keep every section immediately visible so fast scrolling never leaves blank gaps.
  document.querySelectorAll("main .section").forEach((s) => {
    s.classList.remove("reveal");
    s.classList.add("is-visible");
  });
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("categoryGrid")?.addEventListener("error", (event) => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement)) return;
    const fallback = img.dataset.fallback;
    if (fallback && img.src !== new URL(fallback, location.href).href) {
      img.src = fallback;
    } else {
      img.style.visibility = "hidden";
    }
  }, true);
  initScrollReveal();
  loadHomeData();
});
