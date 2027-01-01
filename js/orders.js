import { auth, db } from "./firebase-config.js";
import { showToast } from "./navbar.js?v=20261231-align1";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  collection,
  query,
  where,
  onSnapshot,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  arrayUnion,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

let allOrders = [];
let activeFilter = "all";
let searchTerm = "";

function formatDate(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "";
  }
}

function renderOrders() {
  const listEl = document.getElementById("ordersList");
  if (!listEl) return;

  let filtered = [...allOrders];

  if (activeFilter === "active") {
    filtered = filtered.filter((o) =>
      ["Order Placed", "Order Confirmed", "Processing", "Shipped", "Out for Delivery"].includes(o.status)
    );
  } else if (activeFilter === "delivered") {
    filtered = filtered.filter((o) => o.status === "Delivered");
  } else if (activeFilter === "closed") {
    filtered = filtered.filter((o) =>
      ["Cancelled", "Return Requested", "Returned", "Refund Initiated", "Refunded"].includes(o.status)
    );
  }

  if (searchTerm) {
    const q = searchTerm.toLowerCase();
    filtered = filtered.filter(
      (o) =>
        (o.orderId || "").toLowerCase().includes(q) ||
        (o.items || []).some((i) => (i.name || "").toLowerCase().includes(q))
    );
  }

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="track-card"><p style="color:var(--text-muted);">No matching orders found. <a href="products.html" style="color:var(--primary);font-weight:600;">Continue shopping</a></p></div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((o) => {
      const canCancel = ["Order Placed", "Order Confirmed"].includes(o.status);
      const canReturn = o.status === "Delivered";
      const badgeClass =
        o.status === "Delivered"
          ? "delivered"
          : ["Cancelled", "Returned"].includes(o.status)
            ? "cancelled"
            : "";

      const thumbs = (o.items || [])
        .slice(0, 3)
        .map((i) => `<img src="${i.image || "https://via.placeholder.com/52"}" alt="${i.name}" style="width:52px;height:52px;object-fit:contain;border:1px solid var(--border);border-radius:4px;padding:2px;background:#fff;" />`)
        .join("");

      return `
      <div class="track-card">
        <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:0.75rem;border-bottom:1px solid #F1F5F9;padding-bottom:0.75rem;margin-bottom:0.85rem;">
          <div>
            <strong style="font-size:1rem;">Order #${o.orderId}</strong>
            <div style="font-size:0.82rem;color:var(--text-muted);">
              Payment: ${(o.paymentMethod || "-").replace(/\s*\(DEMO\)$/i, "")} (${o.paymentStatus || "Pending"})${o.estimatedDelivery && o.status !== "Delivered" && o.status !== "Cancelled" ? ` &bull; ETA: ${formatDate(o.estimatedDelivery)}` : ""}
            </div>
          </div>
          <div style="text-align:right;">
            <span class="track-status-badge ${badgeClass}">${o.status}</span>
            <div style="font-weight:800;font-size:1.05rem;margin-top:0.25rem;">₹${Number(o.totalAmount || 0).toLocaleString("en-IN")}</div>
          </div>
        </div>

        <div style="display:flex;align-items:center;gap:0.75rem;margin-bottom:0.9rem;flex-wrap:wrap;">
          <div style="display:flex;gap:0.4rem;">${thumbs}</div>
          <div style="flex:1;font-size:0.88rem;color:#475569;">
            ${(o.items || []).map((i) => `${i.name} (&times;${i.quantity})`).join(", ")}
          </div>
        </div>

        <div style="display:flex;gap:0.6rem;flex-wrap:wrap;">
          <a href="track-order.html?id=${o.orderId}" class="btn btn-primary">Track &amp; Invoice</a>
          <button type="button" class="btn btn-outline" onclick="window.reorderFromList('${o.id}')">Reorder</button>
          ${canCancel ? `<button type="button" class="btn btn-outline" style="color:var(--danger);border-color:var(--danger);" onclick="window.cancelOrder('${o.id}')">Cancel Order</button>` : ""}
          ${canReturn ? `<button type="button" class="btn btn-outline" style="color:#B45309;border-color:#F59E0B;" onclick="window.requestReturnFromList('${o.id}')">Request Return</button>` : ""}
        </div>
      </div>`;
    })
    .join("");
}

window.cancelOrder = async (orderId) => {
  const reason = prompt("Reason for cancelling this order:", "Changed my mind");
  if (reason === null) return;
  try {
    await updateDoc(doc(db, "orders", orderId), {
      status: "Cancelled",
      cancelReason: reason.trim() || "Cancelled by customer",
      currentLocation: "Cancelled",
      statusHistory: arrayUnion({
        status: "Cancelled",
        timestamp: new Date().toISOString(),
        location: "Online Store",
        note: `Cancelled by customer: ${reason.trim() || "Changed my mind"}`
      }),
      updatedAt: serverTimestamp()
    });
    showToast("Order cancelled.", "info");
  } catch {
    showToast("Failed to cancel order.", "error");
  }
};

window.requestReturnFromList = async (orderId) => {
  const reason = prompt("Reason for returning this order:", "Product damaged / defective");
  if (reason === null) return;
  try {
    await updateDoc(doc(db, "orders", orderId), {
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
    showToast("Return request submitted!", "success");
  } catch {
    showToast("Failed to request return.", "error");
  }
};

window.reorderFromList = async (orderId) => {
  const user = auth.currentUser;
  const order = allOrders.find((o) => o.id === orderId);
  if (!user || !order?.items?.length) return;
  try {
    const cartRef = doc(db, "carts", user.uid);
    const snap = await getDoc(cartRef);
    const existing = snap.exists() ? snap.data().items || [] : [];
    for (const item of order.items) {
      const found = existing.find((i) => i.productId === item.productId);
      if (found) found.quantity += Number(item.quantity || 1);
      else existing.push({ ...item, quantity: Number(item.quantity || 1) });
    }
    await setDoc(cartRef, { items: existing, updatedAt: serverTimestamp() });
    showToast("Items added to cart!", "success");
    window.location.href = "cart.html";
  } catch {
    showToast("Failed to reorder items.", "error");
  }
};

document.getElementById("orderSearchInput")?.addEventListener("input", (e) => {
  searchTerm = e.target.value.trim();
  renderOrders();
});

document.querySelectorAll("#orderFilterTabs button").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#orderFilterTabs button").forEach((b) => {
      b.className = "btn btn-outline";
    });
    btn.className = "btn btn-primary";
    activeFilter = btn.dataset.filter;
    renderOrders();
  });
});

onAuthStateChanged(auth, (user) => {
  if (!user) return (window.location.href = "login.html");

  const q = query(collection(db, "orders"), where("userId", "==", user.uid));
  onSnapshot(q, (snap) => {
    allOrders = snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    renderOrders();
  });
});
