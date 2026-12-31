import { db } from "./firebase-config.js";
import { showToast } from "./navbar.js?v=20261223-mobile1";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

let isSubmitting = false;

export function cancelActiveQrPolling(nextPaymentMethod = null) {
  const existing = document.getElementById("demoPaymentBackdrop");
  if (existing) existing.remove();
  isSubmitting = false;
  if (nextPaymentMethod !== null) resetPayButton(nextPaymentMethod);
}

function showPaymentError(msg) {
  const errorBox = document.getElementById("paymentErrorBox");
  if (errorBox) {
    errorBox.textContent = msg;
    errorBox.style.display = "block";
  }
}

function clearPaymentError() {
  const errorBox = document.getElementById("paymentErrorBox");
  if (errorBox) {
    errorBox.textContent = "";
    errorBox.style.display = "none";
  }
}

function resetPayButton(paymentMethod) {
  const btn = document.getElementById("placeOrderBtn");
  if (!btn) return;
  btn.disabled = false;
  if (paymentMethod === "QR") btn.textContent = "Generate QR & Pay";
  else if (paymentMethod === "COD") btn.textContent = "Place Order (Cash on Delivery)";
  else btn.textContent = "Pay & Place Order";
}

function generateOrderId() {
  return `ORD-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
}

function generateTxnRef(prefix = "DEMO") {
  return `${prefix}_TXN_${Date.now()}_${Math.floor(100 + Math.random() * 900)}`;
}

function formatINR(num) {
  return `₹${Number(num || 0).toLocaleString("en-IN")}`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function getCheckoutAttemptId(userId) {
  const key = `em_checkout_attempt_${userId}`;
  let attemptId = sessionStorage.getItem(key);
  if (!attemptId) {
    attemptId = crypto.randomUUID();
    sessionStorage.setItem(key, attemptId);
  }
  return attemptId;
}

function clearCheckoutAttemptId(userId) {
  sessionStorage.removeItem(`em_checkout_attempt_${userId}`);
}

function getOrCreateCheckoutOrderId(userId) {
  const attemptId = getCheckoutAttemptId(userId);
  return `ORD-${attemptId.slice(0, 18).toUpperCase()}`;
}

async function saveDemoOrder({
  user,
  items,
  address,
  totals,
  couponCode,
  paymentMethod,
  paymentStatus,
  txnRef,
  demoMeta = {}
}) {
  if (!user?.uid) throw new Error("Please log in before placing an order.");
  if (!Array.isArray(items) || items.length === 0) throw new Error("Your cart is empty.");
  if (!address) throw new Error("Please select a delivery address.");

  const isCod = paymentMethod === "COD";
  const orderId = getOrCreateCheckoutOrderId(user.uid);
  const orderRef = doc(db, "orders", orderId);

  // If a previous attempt already created this order, avoid re-writing (rules allow create only).
  try {
    const existing = await getDoc(orderRef);
    if (existing.exists()) {
      await setDoc(doc(db, "carts", user.uid), { items: [], updatedAt: serverTimestamp() });
      return orderId;
    }
  } catch {
    // Document does not exist yet or cannot be read before creation; proceed to create.
  }

  const nowIso = new Date().toISOString();
  const safeAddress = {
    id: String(address?.id || ""),
    fullName: String(address?.fullName || user.displayName || "Customer"),
    mobile: String(address?.mobile || ""),
    street: String(address?.street || ""),
    city: String(address?.city || ""),
    state: String(address?.state || ""),
    pincode: String(address?.pincode || "")
  };
  const safeItems = items.map((it) => ({
    productId: String(it?.productId || ""),
    name: String(it?.name || "Product"),
    price: Number.isFinite(Number(it?.price)) ? Number(it.price) : 0,
    image: String(it?.image || ""),
    quantity: Math.max(1, Math.round(Number(it?.quantity || 1)))
  }));
  const finalTxnRef = isCod ? "" : String(txnRef || `TXN_DEMO_${Date.now()}`);
  const safeDemoMeta = {};
  if (!isCod && demoMeta && typeof demoMeta === "object") {
    for (const [k, v] of Object.entries(demoMeta)) {
      if (v !== undefined && v !== null) safeDemoMeta[k] = v;
    }
  }
  const safeSubtotal = Number.isFinite(Number(totals?.subtotal)) ? Number(totals.subtotal) : Number(totals?.total || 0);
  const safeDiscount = Number.isFinite(Number(totals?.discount)) ? Number(totals.discount) : 0;
  const safeShipping = Number.isFinite(Number(totals?.shipping)) ? Number(totals.shipping) : 0;
  const safeTotal = Number.isFinite(Number(totals?.total)) ? Number(totals.total) : Math.max(0, safeSubtotal - safeDiscount + safeShipping);

  const demoOrderDoc = {
    orderId,
    userId: user.uid,
    customerName: safeAddress.fullName,
    customerEmail: String(user.email || ""),
    customerMobile: safeAddress.mobile,
    address: safeAddress,
    items: safeItems,
    subtotal: safeSubtotal,
    discount: safeDiscount,
    shipping: safeShipping,
    totalAmount: safeTotal,
    couponCode: String(couponCode || ""),
    paymentMethod: String(paymentMethod || "RAZORPAY"),
    paymentStatus: isCod ? "Pending" : (paymentStatus === "Pending" ? "Pending" : "Paid (Demo)"),
    paymentId: finalTxnRef,
    transactionId: finalTxnRef,
    isDemo: true,
    demoMeta: safeDemoMeta,
    status: "Order Placed",
    trackingNumber: `ELM${orderId.slice(-8)}`,
    courierName: "ElectroMart Express",
    estimatedDelivery: new Date(Date.now() + 4 * 86400000).toISOString(),
    statusHistory: [{
      status: "Order Placed",
      timestamp: nowIso,
      location: "Online Store",
      note: isCod ? "Cash on Delivery order placed." : "Demo payment completed."
    }],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await setDoc(orderRef, demoOrderDoc);
  await setDoc(doc(db, "carts", user.uid), { items: [], updatedAt: serverTimestamp() });
  const badge = document.getElementById("cartBadge");
  if (badge) badge.textContent = "0";
  return orderId;
}

const BANKS = ["SBI", "HDFC Bank", "ICICI Bank", "Axis Bank", "Kotak Mahindra Bank", "Bank of Baroda"];
const WALLETS = ["PhonePe", "Paytm", "Amazon Pay", "Freecharge"];
const UPI_APPS = ["Google Pay", "PhonePe", "Paytm", "BHIM"];
const EMI_MONTHS = [3, 6, 9, 12];

function formatCardNumber(val) {
  return val.replace(/\D/g, "").slice(0, 16).replace(/(.{4})/g, "$1 ").trim();
}

function formatExpiry(val) {
  const digits = val.replace(/\D/g, "").slice(0, 4);
  if (digits.length >= 3) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return digits;
}

function validateCardFields(prefix = "") {
  const name = document.getElementById(`${prefix}cardName`)?.value.trim() || "";
  const number = (document.getElementById(`${prefix}cardNumber`)?.value || "").replace(/\s/g, "");
  const expiry = document.getElementById(`${prefix}cardExpiry`)?.value.trim() || "";
  const cvv = (document.getElementById(`${prefix}cardCvv`)?.value || "").trim();

  if (name.length < 2) return "Enter the cardholder name.";
  if (!/^\d{13,16}$/.test(number)) return "Enter a valid 13–16 digit test card number.";
  if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) return "Enter expiry in MM/YY format.";
  if (!/^\d{3,4}$/.test(cvv)) return "Enter a valid 3 or 4 digit test CVV.";
  return null;
}

function buildMethodContent(method, amount, orderId, state) {
  if (method === "RAZORPAY") {
    const tab = state.rzpTab || "UPI";
    return `
      <div class="demo-rzp-tabs">
        ${["UPI", "CARD", "NETBANKING", "WALLET"]
          .map((t) => `<button type="button" class="demo-rzp-tab ${tab === t ? "active" : ""}" data-rzp-tab="${t}">${t === "NETBANKING" ? "Banks" : t.charAt(0) + t.slice(1).toLowerCase()}</button>`)
          .join("")}
      </div>
      <div id="rzpTabBody">
        ${buildMethodContent(tab === "CARD" ? "CREDIT_CARD" : tab, amount, orderId, state)}
      </div>
    `;
  }

  if (method === "UPI") {
    const selected = state.upiApp || UPI_APPS[0];
    return `
      <div style="font-size:0.84rem;font-weight:700;color:#334155;">Choose UPI App (Demo)</div>
      <div class="demo-option-grid">
        ${UPI_APPS.map((app) => `<button type="button" class="demo-option-btn ${selected === app ? "selected" : ""}" data-upi-app="${app}">${app}</button>`).join("")}
      </div>
      <div class="demo-field">
        <label for="demoUpiId">Demo UPI ID</label>
        <input type="text" id="demoUpiId" value="${escapeHtml(state.upiId || "demo@upi")}" placeholder="name@upi" />
      </div>
    `;
  }

  if (method === "QR") {
    const upiUri = `upi://pay?pa=electromart.demo@upi&pn=ElectroMart%20DEMO&am=${encodeURIComponent(amount)}&tn=${encodeURIComponent(orderId)}&cu=INR`;
    const qrImg = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}`;
    return `
      <div style="text-align:center;">
        <div class="qr-meta-row" style="margin-top:0;">
          <span class="qr-meta-pill">Order: <strong>${orderId}</strong></span>
          <span class="qr-meta-pill">Amount: <strong>${formatINR(amount)}</strong></span>
        </div>
        <div class="qr-box">
          <img src="${qrImg}" alt="Demo UPI QR Code" />
        </div>
        <p style="font-size:0.82rem;color:#475569;margin-bottom:0.4rem;">
          Scan preview only — this is a <strong>DEMO PAYMENT</strong> QR code. No real bank transfer will occur.
        </p>
      </div>
    `;
  }

  if (method === "CREDIT_CARD" || method === "DEBIT_CARD") {
    const label = method === "CREDIT_CARD" ? "Credit Card" : "Debit Card";
    const testNo = method === "CREDIT_CARD" ? "4111 1111 1111 1111" : "5555 5555 5555 4444";
    return `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.65rem;">
        <span style="font-size:0.84rem;font-weight:700;color:#334155;">${label} Details (Test Mode)</span>
        <button type="button" id="fillTestCardBtn" style="background:none;border:none;color:#2563EB;font-size:0.78rem;font-weight:700;cursor:pointer;text-decoration:underline;">Fill Test Card</button>
      </div>
      <div class="demo-field">
        <label for="cardName">Cardholder Name</label>
        <input type="text" id="cardName" placeholder="Test Customer" value="${escapeHtml(state.cardName || "")}" />
      </div>
      <div class="demo-field">
        <label for="cardNumber">Card Number (Test Only: ${testNo})</label>
        <input type="text" id="cardNumber" inputmode="numeric" maxlength="19" placeholder="${testNo}" value="${escapeHtml(state.cardNumber || "")}" />
      </div>
      <div class="form-grid-2">
        <div class="demo-field">
          <label for="cardExpiry">Expiry (MM/YY)</label>
          <input type="text" id="cardExpiry" maxlength="5" placeholder="12/28" value="${escapeHtml(state.cardExpiry || "")}" />
        </div>
        <div class="demo-field">
          <label for="cardCvv">CVV</label>
          <input type="password" id="cardCvv" inputmode="numeric" maxlength="4" placeholder="123" value="${escapeHtml(state.cardCvv || "")}" />
        </div>
      </div>
      <div style="font-size:0.74rem;color:#64748B;">Card number &amp; CVV are never saved to any database.</div>
    `;
  }

  if (method === "NETBANKING") {
    const selected = state.bank || BANKS[0];
    return `
      <div style="font-size:0.84rem;font-weight:700;color:#334155;">Select Your Bank (Demo)</div>
      <div class="demo-option-grid">
        ${BANKS.map((bank) => `<button type="button" class="demo-option-btn ${selected === bank ? "selected" : ""}" data-bank="${bank}">${bank}</button>`).join("")}
      </div>
      <div style="padding:0.65rem 0.85rem;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;font-size:0.82rem;color:#475569;">
        Selected Bank: <strong style="color:#0F172A;">${selected}</strong> — Demo banking confirmation ready.
      </div>
    `;
  }

  if (method === "WALLET") {
    const selected = state.wallet || WALLETS[0];
    return `
      <div style="font-size:0.84rem;font-weight:700;color:#334155;">Select Mobile Wallet (Demo)</div>
      <div class="demo-option-grid">
        ${WALLETS.map((w) => `<button type="button" class="demo-option-btn ${selected === w ? "selected" : ""}" data-wallet="${w}">${w}</button>`).join("")}
      </div>
      <div style="padding:0.65rem 0.85rem;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:8px;font-size:0.82rem;color:#475569;">
        Selected Wallet: <strong style="color:#0F172A;">${selected}</strong> — Pay ${formatINR(amount)} in demo mode.
      </div>
    `;
  }

  if (method === "EMI") {
    const months = state.emiMonths || 3;
    return `
      <div style="font-size:0.84rem;font-weight:700;color:#334155;margin-bottom:0.6rem;">Choose Demo No-Cost EMI Plan</div>
      ${EMI_MONTHS.map((m) => {
        const monthly = Math.ceil(amount / m);
        return `
          <button type="button" class="demo-emi-row ${months === m ? "selected" : ""}" data-emi="${m}">
            <span><strong>${m} Months</strong> <span style="font-size:0.78rem;color:#16A34A;font-weight:700;">No-Cost EMI</span></span>
            <strong>${formatINR(monthly)}/mo</strong>
          </button>`;
      }).join("")}
    `;
  }

  return "";
}

function getMethodTitle(method) {
  const titles = {
    RAZORPAY: "Razorpay Online Payment",
    UPI: "UPI Payment",
    QR: "UPI QR Code Payment",
    CREDIT_CARD: "Credit Card Payment",
    DEBIT_CARD: "Debit Card Payment",
    NETBANKING: "Net Banking",
    WALLET: "Mobile Wallet",
    EMI: "EMI / No-Cost EMI"
  };
  return titles[method] || method;
}

function openDemoPaymentModal({ user, items, address, totals, couponCode, paymentMethod }) {
  cancelActiveQrPolling();

  let orderId = getOrCreateCheckoutOrderId(user.uid);
  let outcomeRunning = false;
  const state = {
    rzpTab: "UPI",
    upiApp: UPI_APPS[0],
    upiId: "demo@upi",
    bank: BANKS[0],
    wallet: WALLETS[0],
    emiMonths: 3,
    cardName: "",
    cardNumber: "",
    cardExpiry: "",
    cardCvv: ""
  };

  const backdrop = document.createElement("div");
  backdrop.id = "demoPaymentBackdrop";
  backdrop.className = "demo-modal-backdrop";

  const onKeyDown = (e) => {
    if (e.key === "Escape") closeModal("Payment cancelled.");
  };

  function closeModal(toastMsg = "Payment cancelled.") {
    document.removeEventListener("keydown", onKeyDown);
    backdrop.remove();
    isSubmitting = false;
    resetPayButton(paymentMethod);
    if (toastMsg) showToast(toastMsg, "warning");
  }
  document.addEventListener("keydown", onKeyDown);

  function validateCurrentInput() {
    const activeMethod = paymentMethod === "RAZORPAY" ? (state.rzpTab === "CARD" ? "CREDIT_CARD" : state.rzpTab) : paymentMethod;
    if (activeMethod === "UPI") {
      const upiId = document.getElementById("demoUpiId")?.value.trim() || "";
      if (!/^[\w.-]+@[\w.-]+$/.test(upiId)) {
        return "Please enter a valid demo UPI ID (e.g. demo@upi).";
      }
      state.upiId = upiId;
    }
    if (activeMethod === "CREDIT_CARD" || activeMethod === "DEBIT_CARD") {
      const err = validateCardFields("");
      if (err) return err;
    }
    return null;
  }

  async function runOutcome(outcome) {
    if (outcomeRunning) return;
    if (outcome === "cancel") {
      closeModal("Demo payment cancelled. Your cart was not cleared.");
      return;
    }

    if (outcome !== "fail") {
      const valErr = validateCurrentInput();
      if (valErr) {
        const errEl = document.getElementById("demoInlineError");
        if (errEl) {
          errEl.textContent = valErr;
          errEl.style.display = "block";
        }
        return;
      }
    }

    const body = backdrop.querySelector("#demoModalBody");
    const txnRef = generateTxnRef(paymentMethod === "QR" ? "DEMO_QR" : "DEMO");

    outcomeRunning = true;
    // Show processing animation
    body.innerHTML = `
      <div class="demo-state-box">
        <div class="qr-spinner" style="width:42px;height:42px;border-width:4px;"></div>
        <h3 style="margin-top:0.75rem;color:#0F172A;">Processing Demo Payment...</h3>
        <p style="font-size:0.84rem;color:#64748B;margin-top:0.3rem;">Checkout Ref ${orderId} &bull; ${formatINR(totals.total)}</p>
      </div>
    `;

    await new Promise((r) => setTimeout(r, 900));

    if (outcome === "fail") {
      body.innerHTML = `
        <div class="demo-state-box">
          <div class="demo-state-icon error">&times;</div>
          <h3 style="color:#DC2626;">Demo Payment Failed</h3>
          <p style="font-size:0.86rem;color:#475569;margin:0.45rem 0 1.15rem;">
            Simulated transaction <strong>${txnRef}</strong> was declined. No money was charged and your cart is safe.
          </p>
          <div style="display:flex;gap:0.65rem;justify-content:center;flex-wrap:wrap;">
            <button type="button" id="demoRetryBtn" class="btn btn-primary">Retry Payment</button>
            <button type="button" id="demoCloseFailBtn" class="btn btn-outline">Cancel</button>
          </div>
        </div>
      `;
      body.querySelector("#demoRetryBtn")?.addEventListener("click", renderForm);
      body.querySelector("#demoCloseFailBtn")?.addEventListener("click", () => closeModal("Payment failed — try again anytime."));
      outcomeRunning = false;
      return;
    }

    const paymentStatus = outcome === "pending" ? "Pending" : "Paid";
    const demoMeta = {
      channel: paymentMethod === "RAZORPAY" ? `RAZORPAY:${state.rzpTab}` : paymentMethod,
      ...(paymentMethod === "UPI" || (paymentMethod === "RAZORPAY" && state.rzpTab === "UPI") ? { upiApp: state.upiApp, upiId: state.upiId } : {}),
      ...(paymentMethod === "NETBANKING" || (paymentMethod === "RAZORPAY" && state.rzpTab === "NETBANKING") ? { bank: state.bank } : {}),
      ...(paymentMethod === "WALLET" || (paymentMethod === "RAZORPAY" && state.rzpTab === "WALLET") ? { wallet: state.wallet } : {}),
      ...(paymentMethod === "EMI" ? { emiMonths: state.emiMonths, monthlyAmount: Math.ceil(totals.total / state.emiMonths) } : {})
    };

    try {
      orderId = await saveDemoOrder({
        user,
        items,
        address,
        totals,
        couponCode,
        paymentMethod,
        paymentStatus,
        txnRef,
        demoMeta
      });

      const isPaid = paymentStatus === "Paid";
      body.innerHTML = `
        <div class="demo-state-box">
          <div class="demo-state-icon ${isPaid ? "success" : "pending"}">${isPaid ? "✓" : "…"}</div>
          <h3 style="color:${isPaid ? "#16A34A" : "#B45309"};">${isPaid ? "Demo Payment Successful!" : "Order Placed (Payment Pending)"}</h3>
          <p style="font-size:0.86rem;color:#475569;margin:0.45rem 0 0.75rem;">
            Order <strong>${orderId}</strong> &bull; Ref: <strong>${txnRef}</strong>
          </p>
          <p style="font-size:0.78rem;color:#64748B;margin-bottom:1.1rem;">
            TEST MODE: No real money was charged. Redirecting to order confirmation...
          </p>
          <a href="order-success.html?id=${encodeURIComponent(orderId)}" class="btn btn-primary">View Order Confirmation</a>
        </div>
      `;

      showToast(isPaid ? "Demo payment successful! Order confirmed." : "Order placed with Pending demo payment.", isPaid ? "success" : "info");
      clearCheckoutAttemptId(user.uid);
      isSubmitting = false;
      setTimeout(() => {
        window.location.href = `order-success.html?id=${encodeURIComponent(orderId)}`;
      }, 1300);
    } catch (err) {
      outcomeRunning = false;
      console.error("Demo order save failed:", err?.code || err?.name || "error", err?.message || "");
      const code = err?.code ? ` (${err.code})` : "";
      const message = err?.code === "permission-denied"
        ? "Permission denied while saving your order. Please sign out, sign back in, and retry."
        : err?.code === "functions/internal"
          ? "Order service is unavailable. Please try again later."
          : `${err?.message || "Could not save your order."}${code}`;
      body.innerHTML = `
        <div class="demo-state-box">
          <div class="demo-state-icon error">!</div>
          <h3 style="color:#DC2626;">Could Not Save Order</h3>
          <p style="font-size:0.86rem;color:#475569;margin:0.45rem 0 1.15rem;">${escapeHtml(message)}</p>
          <div style="display:flex;gap:0.65rem;justify-content:center;flex-wrap:wrap;">
            <button type="button" id="demoRetrySaveBtn" class="btn btn-primary">Retry</button>
            <button type="button" id="demoCloseSaveErrBtn" class="btn btn-outline">Cancel</button>
          </div>
        </div>
      `;
      body.querySelector("#demoRetrySaveBtn")?.addEventListener("click", renderForm);
      body.querySelector("#demoCloseSaveErrBtn")?.addEventListener("click", () => closeModal("Order was not saved."));
    }
  }

  function renderForm() {
    backdrop.innerHTML = `
      <div class="demo-modal" role="dialog" aria-modal="true" aria-label="${getMethodTitle(paymentMethod)}">
        <div class="demo-modal-header">
          <div>
            <span class="demo-badge">DEMO / TEST MODE</span>
            <h3 style="margin:0;font-size:1.12rem;">${getMethodTitle(paymentMethod)}</h3>
            <div style="font-size:0.82rem;color:#E0E7FF;margin-top:0.2rem;">Checkout Ref ${orderId} &bull; Payable: <strong>${formatINR(totals.total)}</strong></div>
          </div>
          <button type="button" id="demoModalCloseBtn" class="demo-modal-close" aria-label="Close">&times;</button>
        </div>

        <div class="demo-modal-body" id="demoModalBody">
          ${buildMethodContent(paymentMethod, totals.total, orderId, state)}

          <div id="demoInlineError" class="qr-status-msg error" style="display:none;margin-bottom:0.75rem;"></div>

          <button type="button" id="demoPayNowBtn" class="btn btn-accent" style="width:100%;margin-top:0.65rem;padding:0.78rem;">
            ${paymentMethod === "QR" ? `Confirm Demo Payment (${formatINR(totals.total)})` : `Pay ${formatINR(totals.total)} (Demo Mode)`}
          </button>

          <div class="demo-scenario-bar">
            <div class="scenario-label">Test Other Payment Scenarios</div>
            <div class="demo-scenario-btns">
              <button type="button" class="demo-scenario-btn fail" data-outcome="fail">Simulate Fail</button>
              <button type="button" class="demo-scenario-btn pending" data-outcome="pending">Mark Pending</button>
              <button type="button" class="demo-scenario-btn cancel" data-outcome="cancel">Cancel</button>
            </div>
          </div>

          <p class="demo-disclaimer">
            DEMO PAYMENT ONLY — No real money is deducted. Transactions are tagged <code>isDemo: true</code> in Firestore.
          </p>
        </div>
      </div>
    `;

    backdrop.querySelector("#demoModalCloseBtn")?.addEventListener("click", () => closeModal());
    backdrop.querySelector("#demoPayNowBtn")?.addEventListener("click", () => runOutcome("success"));

    backdrop.querySelectorAll("[data-outcome]").forEach((b) => {
      b.addEventListener("click", () => runOutcome(b.dataset.outcome));
    });

    backdrop.querySelectorAll("[data-rzp-tab]").forEach((b) => {
      b.addEventListener("click", () => {
        state.rzpTab = b.dataset.rzpTab;
        renderForm();
      });
    });

    backdrop.querySelectorAll("[data-upi-app]").forEach((b) => {
      b.addEventListener("click", () => {
        state.upiApp = b.dataset.upiApp;
        renderForm();
      });
    });

    backdrop.querySelectorAll("[data-bank]").forEach((b) => {
      b.addEventListener("click", () => {
        state.bank = b.dataset.bank;
        renderForm();
      });
    });

    backdrop.querySelectorAll("[data-wallet]").forEach((b) => {
      b.addEventListener("click", () => {
        state.wallet = b.dataset.wallet;
        renderForm();
      });
    });

    backdrop.querySelectorAll("[data-emi]").forEach((b) => {
      b.addEventListener("click", () => {
        state.emiMonths = Number(b.dataset.emi);
        renderForm();
      });
    });

    const numInput = backdrop.querySelector("#cardNumber");
    const expInput = backdrop.querySelector("#cardExpiry");
    const nameInput = backdrop.querySelector("#cardName");
    const cvvInput = backdrop.querySelector("#cardCvv");

    numInput?.addEventListener("input", (e) => {
      e.target.value = formatCardNumber(e.target.value);
      state.cardNumber = e.target.value;
    });
    expInput?.addEventListener("input", (e) => {
      e.target.value = formatExpiry(e.target.value);
      state.cardExpiry = e.target.value;
    });
    nameInput?.addEventListener("input", (e) => {
      state.cardName = e.target.value;
    });
    cvvInput?.addEventListener("input", (e) => {
      state.cardCvv = e.target.value.replace(/\D/g, "").slice(0, 4);
      e.target.value = state.cardCvv;
    });

    backdrop.querySelector("#fillTestCardBtn")?.addEventListener("click", () => {
      const isCredit = paymentMethod === "CREDIT_CARD" || paymentMethod === "RAZORPAY";
      state.cardName = user.displayName || "Test Customer";
      state.cardNumber = isCredit ? "4111 1111 1111 1111" : "5555 5555 5555 4444";
      state.cardExpiry = "12/28";
      state.cardCvv = "123";
      renderForm();
    });
  }

  document.body.appendChild(backdrop);
  renderForm();
}

export async function processCheckoutPayment({ user, items, address, totals, couponCode, paymentMethod }) {
  if (isSubmitting) return;
  clearPaymentError();

  const btn = document.getElementById("placeOrderBtn");
  isSubmitting = true;
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Processing...";
  }

  try {
    // Cash on Delivery (COD)
    if (paymentMethod === "COD") {
      const orderId = await saveDemoOrder({
        user,
        items,
        address,
        totals,
        couponCode,
        paymentMethod: "COD",
        paymentStatus: "Pending",
        txnRef: generateTxnRef("COD")
      });
      showToast("Order placed successfully (Cash on Delivery)!", "success");
      clearCheckoutAttemptId(user.uid);
      isSubmitting = false;
      setTimeout(() => {
        window.location.href = `order-success.html?id=${encodeURIComponent(orderId)}`;
      }, 700);
      return;
    }

    // All online methods open the interactive Demo Payment Gateway Modal
    openDemoPaymentModal({ user, items, address, totals, couponCode, paymentMethod });
  } catch (err) {
    isSubmitting = false;
    showPaymentError(err?.message || "Payment could not be started. Please retry.");
    showToast("Payment could not be started.", "error");
    resetPayButton(paymentMethod);
  }
}
