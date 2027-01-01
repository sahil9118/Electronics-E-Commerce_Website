import { auth, db } from "./firebase-config.js";
import { escapeHtml } from "./escape.js";
import { showToast } from "./navbar.js?v=20261231-align1";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

let cartItems = [];
let currentUser = null;
const FALLBACK_IMG = "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="85" height="85"><rect width="85" height="85" fill="#F1F5F9"/><text x="50%" y="52%" text-anchor="middle" fill="#64748B" font-size="10">No image</text></svg>'
);

function renderCart() {
  const listEl = document.getElementById("cartItemsList");
  const subtotalEl = document.getElementById("cartSubtotal");
  const shippingEl = document.getElementById("cartShipping");
  const totalEl = document.getElementById("cartTotal");
  const checkoutBtn = document.getElementById("proceedCheckoutBtn");
  const badge = document.getElementById("cartBadge");

  if (!listEl) return;

  if (cartItems.length === 0) {
    listEl.innerHTML = `<p style="color:var(--text-muted);padding:1.5rem 0;">Your cart is empty. <a href="products.html" style="color:var(--secondary);font-weight:600;">Continue shopping</a></p>`;
    if (subtotalEl) subtotalEl.textContent = "₹0";
    if (shippingEl) shippingEl.textContent = "₹0";
    if (totalEl) totalEl.textContent = "₹0";
    if (checkoutBtn) checkoutBtn.style.display = "none";
    if (badge) badge.textContent = "0";
    return;
  }

  let subtotal = 0;
  let totalQty = 0;

  listEl.innerHTML = cartItems
    .map((item, idx) => {
      const itemTotal = Number(item.price) * Number(item.quantity);
      subtotal += itemTotal;
      totalQty += Number(item.quantity);
      return `
      <div class="cart-item">
        <img src="${escapeHtml(item.image || FALLBACK_IMG)}" alt="${escapeHtml(item.name)}" />
        <div style="flex:1;">
          <a href="product-details.html?id=${encodeURIComponent(item.productId)}" style="font-weight:600;color:var(--primary);">${escapeHtml(item.name)}</a>
          <div style="color:var(--secondary);font-weight:700;margin:0.25rem 0;">₹${Number(item.price).toLocaleString("en-IN")}</div>
          ${item.unavailable ? '<div style="color:var(--danger);font-size:0.82rem;">Unavailable</div>' : item.lookupFailed ? '<div style="color:var(--danger);font-size:0.82rem;">Could not verify availability</div>' : Number(item.stock) < Number(item.quantity) ? '<div style="color:var(--danger);font-size:0.82rem;">Insufficient stock available.</div>' : ''}
          <div style="display:flex;align-items:center;gap:1rem;margin-top:0.4rem;">
            <div class="qty-controls">
              <button type="button" onclick="window.updateCartQty(${idx}, -1)">-</button>
              <span>${item.quantity}</span>
              <button type="button" onclick="window.updateCartQty(${idx}, 1)">+</button>
            </div>
            <button type="button" onclick="window.removeCartItem(${idx})" style="background:none;border:none;color:var(--danger);cursor:pointer;font-size:0.85rem;font-weight:600;">Remove</button>
          </div>
        </div>
        <div style="font-weight:700;">₹${itemTotal.toLocaleString("en-IN")}</div>
      </div>`;
    })
    .join("");

  const shipping = subtotal >= 999 ? 0 : 99;
  const total = subtotal + shipping;

  if (subtotalEl) subtotalEl.textContent = `₹${subtotal.toLocaleString("en-IN")}`;
  if (shippingEl) shippingEl.textContent = shipping === 0 ? "FREE" : `₹${shipping}`;
  if (totalEl) totalEl.textContent = `₹${total.toLocaleString("en-IN")}`;
  if (checkoutBtn) {
    checkoutBtn.style.display = "inline-flex";
    const blocked = cartItems.some((item) => item.unavailable || item.lookupFailed || Number(item.stock) < Number(item.quantity));
    checkoutBtn.setAttribute("aria-disabled", String(blocked));
    checkoutBtn.classList.toggle("disabled", blocked);
    checkoutBtn.title = blocked ? "Review unavailable items before checkout" : "";
  }
  if (badge) badge.textContent = totalQty;
}

async function saveCart() {
  if (!currentUser) return;
  await setDoc(doc(db, "carts", currentUser.uid), {
    items: cartItems,
    updatedAt: serverTimestamp()
  });
}

window.updateCartQty = async (index, delta) => {
  const item = cartItems[index];
  if (!item) return;
  const nextQty = item.quantity + delta;
  if (nextQty < 1) return;
  if (delta > 0 && (item.unavailable || item.lookupFailed || nextQty > Number(item.stock ?? 0))) {
    return showToast("Insufficient stock available.", "error");
  }
  item.quantity = nextQty;
  renderCart();
  await saveCart();
};

window.removeCartItem = async (index) => {
  cartItems.splice(index, 1);
  renderCart();
  await saveCart();
  showToast("Item removed from cart.", "info");
};

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (!user) {
    const listEl = document.getElementById("cartItemsList");
    if (listEl) listEl.innerHTML = `<p>Please <a href="login.html" style="color:var(--secondary);font-weight:600;">login</a> to view your cart.</p>`;
    return;
  }
  try {
    const snap = await getDoc(doc(db, "carts", user.uid));
    const storedItems = snap.exists() ? snap.data().items || [] : [];
    cartItems = await Promise.all(storedItems.map(async (item) => {
      try {
        const productSnap = await getDoc(doc(db, "products", item.productId));
        if (!productSnap.exists() || productSnap.data().active === false) return { ...item, unavailable: true };
        const product = productSnap.data();
        const sale = Number(product.discountPrice);
        const regular = Number(product.price);
        return {
          ...item,
          name: product.name || item.name,
          price: sale > 0 && sale < regular ? sale : regular,
          image: product.images?.[0] || product.image || item.image,
          stock: Number(product.stock || 0),
          unavailable: false
        };
      } catch {
        return { ...item, lookupFailed: true };
      }
    }));
    renderCart();
  } catch {
    const listEl = document.getElementById("cartItemsList");
    if (listEl) listEl.textContent = "Unable to load your cart. Please try again.";
  }
});

document.getElementById("proceedCheckoutBtn")?.addEventListener("click", (event) => {
  if (event.currentTarget.getAttribute("aria-disabled") === "true") {
    event.preventDefault();
    showToast("Review unavailable cart items before checkout.", "warning");
  }
});
