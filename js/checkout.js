import { auth, db } from "./firebase-config.js";
import { showToast } from "./navbar.js?v=20261223-mobile1";
import { processCheckoutPayment, cancelActiveQrPolling } from "./payment.js?v=20261231-payfix1";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  addDoc,
  collection,
  query,
  where,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const FALLBACK_IMG =
  "data:image/svg+xml;charset=UTF-8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="8" fill="#F1F5F9"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#94A3B8" font-family="Arial" font-size="10">No Img</text></svg>`
  );

let currentUser = null;
let cartItems = [];
let addresses = [];
let appliedCoupon = null;
let appliedDiscount = 0;

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function calculateDiscount(subtotal) {
  if (!appliedCoupon) return 0;
  return appliedCoupon.type === "percent"
    ? Math.round((subtotal * Number(appliedCoupon.value || 0)) / 100)
    : Math.min(subtotal, Number(appliedCoupon.value || 0));
}

function updateSummary() {
  const subtotal = cartItems.reduce((s, i) => s + Number(i.price || 0) * Number(i.quantity || 1), 0);
  appliedDiscount = calculateDiscount(subtotal);
  const shipping = subtotal >= 999 || subtotal === 0 ? 0 : 99;
  const total = Math.max(0, subtotal - appliedDiscount + shipping);

  const count = cartItems.reduce((s, i) => s + Number(i.quantity || 1), 0);
  const countEl = document.getElementById("chkItemCount");
  if (countEl) countEl.textContent = `${count} item${count === 1 ? "" : "s"}`;

  document.getElementById("chkSubtotal").textContent = `₹${subtotal.toLocaleString("en-IN")}`;
  document.getElementById("chkDiscount").textContent = `-₹${appliedDiscount.toLocaleString("en-IN")}`;
  document.getElementById("chkShipping").textContent = shipping === 0 ? "FREE" : `₹${shipping}`;
  document.getElementById("chkTotal").textContent = `₹${total.toLocaleString("en-IN")}`;

  const cartBadge = document.getElementById("cartBadge");
  if (cartBadge) cartBadge.textContent = count;

  return { subtotal, discount: appliedDiscount, shipping, total };
}

function updatePrimaryButtonLabel() {
  const method = document.querySelector('input[name="paymentMethod"]:checked')?.value || "RAZORPAY";
  const btn = document.getElementById("placeOrderBtn");
  const qrSection = document.getElementById("qrPaymentSection");
  const errorBox = document.getElementById("paymentErrorBox");

  if (errorBox) errorBox.style.display = "none";

  if (method === "QR") {
    cancelActiveQrPolling("QR");
    if (qrSection) qrSection.style.display = "block";
    if (btn) btn.textContent = "Generate QR & Pay";
  } else if (method === "COD") {
    cancelActiveQrPolling("COD");
    if (qrSection) qrSection.style.display = "none";
    if (btn) btn.textContent = "Place Order (Cash on Delivery)";
  } else {
    cancelActiveQrPolling(method);
    if (qrSection) qrSection.style.display = "none";
    if (btn) btn.textContent = "Pay & Place Order";
  }
}

function renderCartItems() {
  const listEl = document.getElementById("chkItemsList");
  if (!listEl) return;

  if (cartItems.length === 0) {
    listEl.innerHTML = `<p style="color:var(--text-muted);font-size:0.9rem;padding:0.75rem 0;">Your cart is empty.</p>`;
    return;
  }

  listEl.innerHTML = cartItems
    .map((item, idx) => {
      const price = Number(item.price || 0);
      const qty = Math.max(1, Number(item.quantity || 1));
      const lineTotal = price * qty;
      const img = item.image || FALLBACK_IMG;
      return `
      <div class="chk-item-card">
        <img src="${escapeHtml(img)}" onerror="this.onerror=null;this.src='${FALLBACK_IMG}';" alt="${escapeHtml(item.name)}" class="chk-item-img" width="64" height="64" style="width:64px;height:64px;max-width:64px;max-height:64px;object-fit:contain;flex:0 0 64px;" />
        <div class="chk-item-body">
          <div class="chk-item-title">${escapeHtml(item.name)}</div>
          <div class="chk-item-price">Unit price: ₹${price.toLocaleString("en-IN")}</div>
          ${item.unavailable ? '<div style="color:var(--danger);font-size:0.82rem;">Product unavailable</div>' : item.lookupFailed ? '<div style="color:var(--danger);font-size:0.82rem;">Could not verify availability</div>' : Number(item.stock) < qty ? '<div style="color:var(--danger);font-size:0.82rem;">Insufficient stock</div>' : ''}
          <div class="chk-item-controls">
            <div style="display:flex;align-items:center;gap:0.5rem;">
              <div class="chk-qty-box">
                <button type="button" class="chk-qty-btn" onclick="window.updateCheckoutQty(${idx}, -1)" aria-label="Decrease quantity">&minus;</button>
                <span class="chk-qty-val">${qty}</span>
                <button type="button" class="chk-qty-btn" onclick="window.updateCheckoutQty(${idx}, 1)" aria-label="Increase quantity">+</button>
              </div>
              <button type="button" class="chk-remove-btn" onclick="window.removeCheckoutItem(${idx})">Remove</button>
            </div>
            <span class="chk-line-total">₹${lineTotal.toLocaleString("en-IN")}</span>
          </div>
        </div>
      </div>`;
    })
    .join("");
}

async function persistCart() {
  if (!currentUser) return;
  await setDoc(doc(db, "carts", currentUser.uid), {
    items: cartItems,
    updatedAt: serverTimestamp()
  });
}

window.updateCheckoutQty = async (idx, delta) => {
  const item = cartItems[idx];
  if (!item) return;
  const maxStock = Number(item.stock ?? 99);
  const nextQty = Number(item.quantity || 1) + delta;

  if (nextQty < 1) return;
  if (delta > 0 && (item.unavailable || item.lookupFailed || nextQty > maxStock)) {
    return showToast(`Only ${maxStock} unit(s) available in stock.`, "warning");
  }

  cancelActiveQrPolling();
  item.quantity = nextQty;
  renderCartItems();
  updateSummary();
  await persistCart();
};

window.removeCheckoutItem = async (idx) => {
  cancelActiveQrPolling();
  cartItems.splice(idx, 1);
  await persistCart();

  if (cartItems.length === 0) {
    showToast("Your cart is now empty.", "info");
    window.location.href = "cart.html";
    return;
  }

  renderCartItems();
  updateSummary();
  showToast("Item removed from order.", "info");
};

async function hydrateCartProducts(rawItems) {
  const hydrated = await Promise.all(
    rawItems.map(async (item) => {
      if (!item.productId) return { ...item, unavailable: true };
      try {
        const snap = await getDoc(doc(db, "products", item.productId));
        if (snap.exists() && snap.data().active !== false) {
          const p = snap.data();
          const finalPrice =
            Number(p.discountPrice || 0) > 0 && Number(p.discountPrice) < Number(p.price || 0)
              ? Number(p.discountPrice)
              : Number(p.price || item.price || 0);
          return {
            ...item,
            name: p.name || item.name,
            price: finalPrice,
            image: (Array.isArray(p.images) && p.images[0]) || p.image || item.image || "",
            stock: Number(p.stock ?? item.stock ?? 99)
          };
        }
        return { ...item, unavailable: true };
      } catch {
        return { ...item, lookupFailed: true };
      }
    })
  );
  return hydrated;
}

function renderAddresses(selectedIndex = 0) {
  const addrContainer = document.getElementById("checkoutAddresses");
  const inlineForm = document.getElementById("inlineAddressForm");
  if (!addrContainer) return;

  if (addresses.length === 0) {
    addrContainer.innerHTML = `<p style="color:var(--text-muted);font-size:0.9rem;">No saved addresses yet. Add your delivery address below.</p>`;
    if (inlineForm) inlineForm.style.display = "block";
    return;
  }

  addrContainer.innerHTML = addresses
    .map(
      (a, idx) => `
    <label class="address-option">
      <input type="radio" name="selectedAddress" value="${idx}" ${idx === selectedIndex ? "checked" : ""} />
      <div>
        <div style="font-weight:700;color:#0F172A;">${escapeHtml(a.fullName)} &bull; ${escapeHtml(a.mobile)}</div>
        <div style="font-size:0.86rem;color:var(--text-muted);margin-top:0.15rem;">${escapeHtml(a.street)}, ${escapeHtml(a.city)}, ${escapeHtml(a.state)} - ${escapeHtml(a.pincode)}</div>
      </div>
    </label>`
    )
    .join("");
}

async function loadCheckoutData(user) {
  const cartSnap = await getDoc(doc(db, "carts", user.uid));
  const rawItems = cartSnap.exists() ? cartSnap.data().items || [] : [];

  if (rawItems.length === 0) {
    showToast("Your cart is empty.", "warning");
    return (window.location.href = "cart.html");
  }

  cartItems = await hydrateCartProducts(rawItems);
  renderCartItems();

  const addrSnap = await getDocs(query(collection(db, "addresses"), where("userId", "==", user.uid)));
  addresses = addrSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  renderAddresses(0);

  updateSummary();
  updatePrimaryButtonLabel();
}

document.getElementById("toggleNewAddressBtn")?.addEventListener("click", () => {
  const form = document.getElementById("inlineAddressForm");
  if (!form) return;
  form.style.display = form.style.display === "none" ? "block" : "none";
});

document.getElementById("inlineAddressForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;

  const fullName = document.getElementById("chkAddrName").value.trim();
  const mobile = document.getElementById("chkAddrMobile").value.trim();
  const street = document.getElementById("chkAddrStreet").value.trim();
  const city = document.getElementById("chkAddrCity").value.trim();
  const state = document.getElementById("chkAddrState").value.trim();
  const pincode = document.getElementById("chkAddrPincode").value.trim();

  if (!/^\d{10}$/.test(mobile)) {
    return showToast("Please enter a valid 10-digit mobile number.", "error");
  }
  if (!/^\d{6}$/.test(pincode)) {
    return showToast("Please enter a valid 6-digit PIN code.", "error");
  }

  const saveBtn = document.getElementById("saveInlineAddrBtn");
  saveBtn.disabled = true;
  saveBtn.textContent = "Saving...";

  try {
    const newAddr = {
      userId: currentUser.uid,
      fullName,
      mobile,
      street,
      city,
      state,
      pincode,
      createdAt: serverTimestamp()
    };
    const docRef = await addDoc(collection(db, "addresses"), newAddr);
    addresses.push({ id: docRef.id, ...newAddr });
    renderAddresses(addresses.length - 1);
    e.target.reset();
    e.target.style.display = "none";
    showToast("Delivery address saved & selected!", "success");
  } catch (err) {
    showToast(err?.message || "Failed to save address.", "error");
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = "Save & Use Address";
  }
});

document.querySelectorAll('input[name="paymentMethod"]').forEach((radio) => {
  radio.addEventListener("change", updatePrimaryButtonLabel);
});

document.getElementById("applyCouponBtn")?.addEventListener("click", async () => {
  const code = document.getElementById("couponInput").value.trim().toUpperCase();
  if (!code) return;

  const snap = await getDocs(query(collection(db, "coupons"), where("code", "==", code), where("active", "==", true)));
  if (snap.empty) {
    appliedCoupon = null;
    updateSummary();
    return showToast("Invalid or expired coupon code.", "error");
  }

  appliedCoupon = snap.docs[0].data();
  updateSummary();
  showToast(`Coupon ${code} applied!`, "success");
});

document.getElementById("placeOrderBtn")?.addEventListener("click", async () => {
  if (!currentUser) return;
  if (cartItems.length === 0) {
    return showToast("Your cart is empty.", "warning");
  }
  if (cartItems.some((item) => item.unavailable || item.lookupFailed || Number(item.stock) < Number(item.quantity))) {
    return showToast("Insufficient stock available.", "error");
  }

  const addrIdx = document.querySelector('input[name="selectedAddress"]:checked')?.value;
  if (addrIdx === undefined || !addresses[addrIdx]) {
    return showToast("Please select a delivery address.", "error");
  }

  const paymentMethod = document.querySelector('input[name="paymentMethod"]:checked')?.value || "RAZORPAY";
  const totals = updateSummary();

  await processCheckoutPayment({
    user: currentUser,
    items: cartItems,
    address: addresses[addrIdx],
    totals,
    couponCode: appliedCoupon ? document.getElementById("couponInput").value.trim().toUpperCase() : "",
    paymentMethod
  });
});

onAuthStateChanged(auth, (user) => {
  if (!user) return (window.location.href = "login.html");
  currentUser = user;
  loadCheckoutData(user);
});
