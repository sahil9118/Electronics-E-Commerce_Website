import { auth, db, functions } from "./firebase-config.js";
import { showToast } from "./navbar.js?v=20261231-align1";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { httpsCallable } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";
import {
  doc,
  onSnapshot,
  updateDoc,
  setDoc,
  getDoc,
  addDoc,
  collection,
  arrayUnion,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const STEPS = [
  { key: "Order Placed", icon: "✓" },
  { key: "Order Confirmed", icon: "✓" },
  { key: "Processing", icon: "📦" },
  { key: "Shipped", icon: "🚚" },
  { key: "Out for Delivery", icon: "🛵" },
  { key: "Delivered", icon: "🏠" }
];

let activeUnsub = null;
let currentOrder = null;
let authResolved = false;
let currentUser = null;
let pendingOrderId = null;

function formatDate(iso) {
  if (!iso) return "-";
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "-";
  }
}

function renderOrderTracking(o) {
  currentOrder = o;
  const resultEl = document.getElementById("trackingResult");
  if (!resultEl) return;

  const isSpecialStatus = ["Cancelled", "Return Requested", "Returned", "Refund Initiated", "Refunded"].includes(o.status);
  const currentIdx = STEPS.findIndex((s) => s.key === o.status);

  const badgeClass =
    o.status === "Delivered"
      ? "delivered"
      : ["Cancelled", "Returned"].includes(o.status)
        ? "cancelled"
        : "";

  const stepperHtml = isSpecialStatus
    ? `<div style="padding:1rem;border-radius:6px;background:${o.status === "Cancelled" ? "#FEF2F2" : "#FFFBEB"};border:1px solid ${o.status === "Cancelled" ? "#FECACA" : "#FDE68A"};color:${o.status === "Cancelled" ? "var(--danger)" : "#92400E"};font-weight:700;margin:1rem 0;">
        Status: ${o.status}${o.cancelReason ? ` — Reason: ${o.cancelReason}` : ""}${o.returnReason ? ` — Reason: ${o.returnReason}` : ""}
      </div>`
    : `<div class="stepper-wrap">
        ${STEPS.map((step, idx) => {
          const cls = idx < currentIdx ? "done" : idx === currentIdx ? "active" : "";
          return `
            <div class="step-node ${cls}">
              <div class="step-circle">${idx <= currentIdx ? step.icon : idx + 1}</div>
              <div class="step-label">${step.key}</div>
            </div>`;
        }).join("")}
      </div>`;

  const otpBanner =
    o.status === "Out for Delivery" && o.deliveryOtp
      ? `<div class="otp-banner">
          <div>
            <div style="font-weight:700;color:#92400E;">Delivery Verification OTP</div>
            <div style="font-size:0.84rem;color:#B45309;">Share this 4-digit code with the delivery agent when your package arrives.</div>
          </div>
          <span class="otp-code">${o.deliveryOtp}</span>
        </div>`
      : "";

  const historyList = [...(o.statusHistory || [])].reverse();
  const timelineHtml = historyList.length
    ? historyList
        .map(
          (h) => `
        <div class="timeline-entry">
          <div style="font-weight:700;font-size:0.93rem;">${h.status}</div>
          <div style="font-size:0.82rem;color:var(--text-muted);">
            ${h.timestamp ? new Date(h.timestamp).toLocaleString("en-IN") : ""}${h.location ? ` &bull; ${h.location}` : ""}
          </div>
          ${h.note ? `<div style="font-size:0.84rem;color:#475569;margin-top:0.15rem;">${h.note}</div>` : ""}
        </div>`
        )
        .join("")
    : `<div class="timeline-entry"><div style="font-weight:700;">Order Placed</div></div>`;

  const itemsHtml = (o.items || [])
    .map(
      (item) => `
      <div class="track-item-row">
        <img src="${item.image || "https://via.placeholder.com/64"}" alt="${item.name}" />
        <div style="flex:1;">
          <div style="font-weight:600;font-size:0.93rem;">${item.name}</div>
          <div style="font-size:0.82rem;color:var(--text-muted);">Qty: ${item.quantity} &times; ₹${Number(item.price || 0).toLocaleString("en-IN")}</div>
        </div>
        <div style="font-weight:700;">₹${(Number(item.price || 0) * Number(item.quantity || 1)).toLocaleString("en-IN")}</div>
      </div>`
    )
    .join("");

  const canCancel = ["Order Placed", "Order Confirmed", "Processing"].includes(o.status);
  const canReturn = o.status === "Delivered";
  const subtotal = Number(o.subtotal ?? o.totalAmount ?? 0);
  const discount = Number(o.discount || 0);
  const shipping = Number(o.shipping || 0);
  const total = Number(o.totalAmount || 0);
  const gstIncluded = Math.round(total - total / 1.18);

  resultEl.innerHTML = `
    <div class="track-card">
      <div class="track-header">
        <div>
          <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;margin-bottom:0.35rem;">
            <h2 style="font-size:1.3rem;color:#212121;">Order #${o.orderId}</h2>
            <span class="track-status-badge ${badgeClass}">
              ${!isSpecialStatus && o.status !== "Delivered" ? `<span class="live-dot"></span>` : ""}${o.status}
            </span>
          </div>
          <div style="font-size:0.85rem;color:var(--text-muted);">
            Placed on ${formatDate(o.statusHistory?.[0]?.timestamp)} &bull; Current hub: <strong>${o.currentLocation || "Processing Center"}</strong>
          </div>
        </div>
        <div class="no-print" style="display:flex;gap:0.5rem;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline" onclick="window.print()">Print Invoice</button>
          <button type="button" class="btn btn-primary" onclick="window.reorderItems()">Reorder</button>
          ${canCancel ? `<button type="button" class="btn btn-outline" style="color:var(--danger);border-color:var(--danger);" onclick="window.cancelTrackedOrder()">Cancel Order</button>` : ""}
          ${canReturn ? `<button type="button" class="btn btn-outline" style="color:#B45309;border-color:#F59E0B;" onclick="window.requestOrderReturn()">Request Return</button>` : ""}
        </div>
      </div>

      ${stepperHtml}
      ${otpBanner}

      <div style="display:flex;align-items:center;gap:0.75rem;padding:0.9rem 1.1rem;border-radius:8px;background:#EFF6FF;border:1px solid #BFDBFE;margin:0.75rem 0 1.25rem;">
        <span style="font-size:1.35rem;" aria-hidden="true">📍</span>
        <div>
          <div style="font-size:0.78rem;font-weight:700;color:#1D4ED8;text-transform:uppercase;letter-spacing:0.03em;">Current Location</div>
          <div style="font-size:0.98rem;font-weight:700;color:#0F172A;">${o.currentLocation || o.statusHistory?.[o.statusHistory.length - 1]?.location || (o.status === "Delivered" ? "Delivered to Customer Address" : "Processing Center")}</div>
        </div>
      </div>

      <div class="track-info-grid">
        <div class="track-info-item">
          <div class="info-label">Estimated Delivery</div>
          <div class="info-val" style="color:var(--success);">${o.status === "Delivered" ? "Delivered" : formatDate(o.estimatedDelivery)}</div>
        </div>
        <div class="track-info-item">
          <div class="info-label">Courier Partner</div>
          <div class="info-val">${o.courierName || "ElectroMart Express"}</div>
        </div>
        <div class="track-info-item">
          <div class="info-label">Tracking / AWB No.</div>
          <div class="info-val">${o.trackingNumber || "Generating..."}</div>
        </div>
        <div class="track-info-item">
          <div class="info-label">Delivery Agent</div>
          <div class="info-val">${o.deliveryAgentName ? `${o.deliveryAgentName} (${o.deliveryAgentPhone || "-"})` : "Assigned when out for delivery"}</div>
        </div>
      </div>

      <h3 style="font-size:1rem;margin-bottom:0.85rem;color:#212121;">Tracking Timeline</h3>
      <div class="timeline-list">${timelineHtml}</div>
    </div>

    <div class="track-details-grid">
      <div class="track-card">
        <h3 style="font-size:1.05rem;margin-bottom:0.75rem;color:#212121;">Items in This Order (${(o.items || []).length})</h3>
        ${itemsHtml}
      </div>

      <div>
        <div class="track-card">
          <h3 style="font-size:1.05rem;margin-bottom:0.65rem;color:#212121;">Shipping Address</h3>
          <div style="font-size:0.9rem;line-height:1.7;">
            <strong>${o.address?.fullName || o.customerName || "-"}</strong><br />
            ${o.address?.street || "-"}<br />
            ${o.address?.city || ""}, ${o.address?.state || ""} - ${o.address?.pincode || ""}<br />
            Phone: ${o.address?.mobile || o.customerMobile || "-"}
          </div>
        </div>

        <div class="track-card">
          <h3 style="font-size:1.05rem;margin-bottom:0.65rem;color:#212121;">Payment &amp; Invoice Summary</h3>
          <div style="font-size:0.9rem;display:flex;justify-content:space-between;margin-bottom:0.4rem;">
            <span>Subtotal</span><span>₹${subtotal.toLocaleString("en-IN")}</span>
          </div>
          ${discount > 0 ? `<div style="font-size:0.9rem;display:flex;justify-content:space-between;margin-bottom:0.4rem;color:var(--success);"><span>Discount</span><span>-₹${discount.toLocaleString("en-IN")}</span></div>` : ""}
          <div style="font-size:0.9rem;display:flex;justify-content:space-between;margin-bottom:0.4rem;">
            <span>Shipping</span><span>${shipping === 0 ? "FREE" : `₹${shipping}`}</span>
          </div>
          <div style="font-size:0.82rem;color:var(--text-muted);display:flex;justify-content:space-between;margin-bottom:0.5rem;">
            <span>GST Included (18%)</span><span>₹${gstIncluded.toLocaleString("en-IN")}</span>
          </div>
          <div style="font-size:1.1rem;font-weight:800;display:flex;justify-content:space-between;border-top:1px solid var(--border);padding-top:0.6rem;margin-top:0.5rem;">
            <span>Total</span><span>₹${total.toLocaleString("en-IN")}</span>
          </div>
          <div style="font-size:0.82rem;color:var(--text-muted);margin-top:0.65rem;">
            Method: <strong>${(o.paymentMethod || "-").replace(/\s*\(DEMO\)$/i, "")}</strong> &bull; Status: <strong style="color:${o.paymentStatus === "Paid" ? "var(--success)" : "#B45309"};">${o.paymentStatus || "Pending"}</strong>
          </div>
        </div>
      </div>
    </div>
  `;
}

function trackOrder(rawOrderId) {
  const resultEl = document.getElementById("trackingResult");
  const orderId = (rawOrderId || "").trim().replace(/^#/, "");
  if (!resultEl || !orderId) return;

  pendingOrderId = orderId;

  if (activeUnsub) {
    activeUnsub();
    activeUnsub = null;
  }

  if (!authResolved) {
    resultEl.innerHTML = `<div class="track-card"><p style="color:var(--text-muted);">Checking your account and loading live tracking...</p></div>`;
    return;
  }

  if (!currentUser) {
    resultEl.innerHTML = `<div class="track-card"><p style="color:var(--danger);font-weight:600;">Please <a href="login.html" style="color:var(--primary);text-decoration:underline;">login</a> with the account that placed order <strong>${orderId}</strong> to view live tracking.</p></div>`;
    return;
  }

  resultEl.innerHTML = `<div class="track-card"><p style="color:var(--text-muted);">Connecting to live tracking...</p></div>`;

  activeUnsub = onSnapshot(
    doc(db, "orders", orderId),
    async (snap) => {
      if (!snap.exists()) {
        resultEl.innerHTML = `<div class="track-card"><p style="color:var(--danger);font-weight:600;">Order ID <strong>${orderId}</strong> not found.</p></div>`;
        return;
      }
      let deliveryOtp = snap.data().deliveryOtp || "";
      if (snap.data().status === "Out for Delivery") {
        try {
          const otpSnap = await getDoc(doc(db, "deliveryOtps", snap.id));
          deliveryOtp = otpSnap.data()?.code || deliveryOtp;
        } catch {
          // Existing orders may still keep their delivery code in the order document.
        }
      }
      renderOrderTracking({ id: snap.id, ...snap.data(), deliveryOtp });
    },
    (err) => {
      if (err?.code === "permission-denied") {
        resultEl.innerHTML = `<div class="track-card"><p style="color:var(--danger);font-weight:600;">This order belongs to a different account. You are signed in as <strong>${currentUser.email || "another user"}</strong>. Please <a href="login.html" style="color:var(--primary);text-decoration:underline;">login</a> with the account that placed this order.</p></div>`;
      } else {
        resultEl.innerHTML = `<div class="track-card"><p style="color:var(--danger);">Unable to load tracking details right now. Please try again.</p></div>`;
      }
    }
  );
}

window.cancelTrackedOrder = async () => {
  if (!currentOrder || !currentUser) return;
  if (!["Order Placed", "Order Confirmed", "Processing"].includes(currentOrder.status)) {
    return showToast(
      currentOrder.status === "Cancelled"
        ? "This order is already cancelled."
        : "Orders that have been shipped or delivered cannot be cancelled.",
      "warning"
    );
  }
  const reason = prompt("Please enter a reason for cancellation:", "Changed my mind");
  if (reason === null) return;
  const cleanReason = (reason.trim() || "Cancelled by customer").slice(0, 300);

  try {
    await updateDoc(doc(db, "orders", currentOrder.id), {
      status: "Cancelled",
      cancelReason: cleanReason,
      currentLocation: "Cancelled",
      statusHistory: arrayUnion({
        status: "Cancelled",
        timestamp: new Date().toISOString(),
        location: "Online Store",
        note: `Cancelled by customer: ${cleanReason}`
      }),
      updatedAt: serverTimestamp()
    });
    addDoc(collection(db, "notifications"), {
      userId: currentUser.uid,
      orderId: currentOrder.id,
      title: "Order Cancelled",
      message: `Your order ${currentOrder.id} has been cancelled.`,
      read: false,
      createdAt: serverTimestamp()
    }).catch(() => {});
    showToast("Order cancelled successfully.", "success");
  } catch (err) {
    console.error("Tracked order cancel failed:", err?.code || err?.message);
    showToast(
      err?.code === "permission-denied"
        ? "This order can no longer be cancelled online."
        : "Failed to cancel order. Please try again.",
      "error"
    );
  }
};

window.requestOrderReturn = async () => {
  if (!currentOrder) return;
  const reason = prompt("Why would you like to return this order?", "Product damaged / not as expected");
  if (reason === null) return;

  try {
    await updateDoc(doc(db, "orders", currentOrder.id), {
      status: "Return Requested",
      returnReason: reason.trim() || "Customer requested return",
      statusHistory: arrayUnion({
        status: "Return Requested",
        timestamp: new Date().toISOString(),
        location: "Customer Request",
        note: `Return requested: ${reason.trim() || "Customer requested return"}`
      }),
      updatedAt: serverTimestamp()
    });
    showToast("Return request submitted! Admin will review it shortly.", "success");
  } catch {
    showToast("Failed to submit return request.", "error");
  }
};

window.reorderItems = async () => {
  const user = auth.currentUser;
  if (!user) {
    showToast("Please login to reorder.", "warning");
    return (window.location.href = "login.html");
  }
  if (!currentOrder?.items?.length) return;

  try {
    const cartRef = doc(db, "carts", user.uid);
    const snap = await getDoc(cartRef);
    const existing = snap.exists() ? snap.data().items || [] : [];
    for (const item of currentOrder.items) {
      const found = existing.find((i) => i.productId === item.productId);
      if (found) found.quantity += Number(item.quantity || 1);
      else existing.push({ ...item, quantity: Number(item.quantity || 1) });
    }
    await setDoc(cartRef, { items: existing, updatedAt: serverTimestamp() });
    showToast("Items added to your cart!", "success");
    window.location.href = "cart.html";
  } catch {
    showToast("Failed to reorder items.", "error");
  }
};

document.getElementById("trackForm")?.addEventListener("submit", (e) => {
  e.preventDefault();
  const id = document.getElementById("trackOrderIdInput").value.trim();
  if (id) {
    window.history.replaceState({}, "", `track-order.html?id=${encodeURIComponent(id)}`);
    trackOrder(id);
  }
});

onAuthStateChanged(auth, (user) => {
  authResolved = true;
  currentUser = user;
  const urlId = new URLSearchParams(window.location.search).get("id");
  const targetId = pendingOrderId || urlId;
  if (targetId) {
    const input = document.getElementById("trackOrderIdInput");
    if (input && !input.value) input.value = targetId;
    trackOrder(targetId);
  }
});

document.addEventListener("DOMContentLoaded", () => {
  const id = new URLSearchParams(window.location.search).get("id");
  if (id) {
    const input = document.getElementById("trackOrderIdInput");
    if (input) input.value = id;
    trackOrder(id);
  }
});
