import { auth, db } from "./firebase-config.js";
import { showToast } from "./navbar.js?v=20261221-7";
import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  collection,
  addDoc,
  query,
  where,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const params = new URLSearchParams(window.location.search);
const productId = params.get("id");
let currentProduct = null;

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
    const stock = Number(currentProduct.stock ?? 0);
    const images = currentProduct.images?.length
      ? currentProduct.images
      : ["https://via.placeholder.com/400x350?text=Electronics"];

    const specsRows = currentProduct.specifications
      ? Object.entries(currentProduct.specifications)
          .map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`)
          .join("")
      : `<tr><td colspan="2" style="color:var(--text-muted);">No specifications listed.</td></tr>`;

    container.innerHTML = `
      <div class="details-grid">
        <div>
          <div class="gallery-main">
            <img id="mainGalleryImg" src="${images[0]}" alt="${currentProduct.imageAlt || currentProduct.name}" />
          </div>
          <div class="gallery-thumbs">
            ${images
              .map(
                (img, idx) =>
                  `<img src="${img}" class="${idx === 0 ? "active" : ""}" onclick="document.getElementById('mainGalleryImg').src='${img}';document.querySelectorAll('.gallery-thumbs img').forEach(i=>i.classList.remove('active'));this.classList.add('active');" alt="${currentProduct.imageAlt || currentProduct.name} thumbnail" />`
              )
              .join("")}
          </div>
        </div>

        <div>
          <div style="font-size:0.85rem;color:var(--secondary);font-weight:600;margin-bottom:0.35rem;">
            ${currentProduct.category || "Electronics"} &bull; ${currentProduct.brand || "Brand"}
          </div>
          <h1 style="font-size:1.75rem;color:var(--primary);margin-bottom:0.75rem;">${currentProduct.name}</h1>

          <div class="product-price-row" style="margin-bottom:1rem;">
            <span class="price-current" style="font-size:1.65rem;">₹${finalPrice.toLocaleString("en-IN")}</span>
            ${hasDiscount ? `<span class="price-original" style="font-size:1rem;">₹${price.toLocaleString("en-IN")}</span>` : ""}
          </div>

          <p id="productStockStatus" style="margin-bottom:1rem;font-weight:600;color:${stock > 0 ? "var(--success)" : "var(--danger)"};">
            ${stock > 0 ? `In Stock (${stock} available)` : "Out of Stock"}
          </p>

          <p style="color:var(--text-muted);margin-bottom:1.5rem;">${currentProduct.description || ""}</p>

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

    document.getElementById("addToCartBtn")?.addEventListener("click", () => handleAddToCart(false));
    document.getElementById("buyNowBtn")?.addEventListener("click", () => handleAddToCart(true));
    onSnapshot(doc(db, "products", productId), (updated) => {
      if (!updated.exists()) return;
      currentProduct = { id: updated.id, ...updated.data() };
      if (currentProduct.active === false) {
        container.innerHTML = `<p>Product not found.</p>`;
        return;
      }
      if (!container.querySelector('.details-grid')) {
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
    loadReviews();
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
        image: currentProduct.images?.[0] || "",
        quantity: qty,
        stock
      });
    }

    await setDoc(cartRef, { items, updatedAt: serverTimestamp() });
    const badge = document.getElementById("cartBadge");
    if (badge) badge.textContent = items.reduce((s, i) => s + i.quantity, 0);

    if (!redirectToCheckout) document.dispatchEvent(new CustomEvent("electromart:cart-added", { detail: {
      source: document.getElementById("mainGalleryImg") || document.getElementById("addToCartBtn"),
      image: currentProduct.images?.[0] || currentProduct.image || ""
    } }));

    if (redirectToCheckout) {
      window.location.href = "checkout.html";
      return;
    }
    showToast("Added to cart!", "success");
  } catch {
    showToast("Failed to update cart.", "error");
  }
}

async function loadReviews() {
  const list = document.getElementById("reviewsList");
  if (!list) return;

  try {
    const q = query(collection(db, "reviews"), where("productId", "==", productId));
    const snap = await getDocs(q);
    if (snap.empty) {
      list.innerHTML = `<p style="color:var(--text-muted);">No reviews yet. Be the first to review!</p>`;
      return;
    }
    list.innerHTML = snap.docs
      .map((d) => {
        const r = d.data();
        return `
        <div style="padding:1rem;border-bottom:1px solid var(--border);">
          <div style="font-weight:600;">${r.userName || "Customer"} &bull; <span style="color:var(--accent);">${"★".repeat(r.rating || 5)}</span></div>
          <p style="color:var(--text-muted);margin-top:0.3rem;">${r.comment || ""}</p>
        </div>`;
      })
      .join("");
  } catch {
    list.innerHTML = "";
  }
}

document.getElementById("reviewForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const user = auth.currentUser;
  if (!user) {
    return showToast("Please login to submit a review.", "warning");
  }
  const rating = Number(document.getElementById("reviewRating").value);
  const comment = document.getElementById("reviewComment").value.trim();
  if (!comment) return;

  try {
    await addDoc(collection(db, "reviews"), {
      productId,
      userId: user.uid,
      userName: user.displayName || "Customer",
      rating,
      comment,
      createdAt: serverTimestamp()
    });
    showToast("Review submitted!", "success");
    e.target.reset();
    loadReviews();
  } catch {
    showToast("Failed to submit review.", "error");
  }
});

document.addEventListener("DOMContentLoaded", loadProductDetails);
