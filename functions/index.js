const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentCreated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const admin = require("firebase-admin");
const Razorpay = require("razorpay");
const crypto = require("crypto");
const nodemailer = require("nodemailer");

admin.initializeApp();
const db = admin.firestore();

function getRazorpayClient() {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new HttpsError(
      "failed-precondition",
      "Razorpay API keys are not configured on the backend. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in Firebase Functions."
    );
  }
  return {
    keyId,
    keySecret,
    client: new Razorpay({ key_id: keyId, key_secret: keySecret })
  };
}

function getTransporter() {
  return nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS
    }
  });
}

function escapeHtml(value) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function buildOrderEmailHtml(order, statusTitle) {
  const itemsHtml = (order.items || [])
    .map((i) => `<li>${escapeHtml(i.name)} &times; ${Number(i.quantity)} — ₹${Number(i.price * i.quantity).toLocaleString("en-IN")}</li>`)
    .join("");

  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;border:1px solid #E2E8F0;border-radius:10px;overflow:hidden;">
      <div style="background:#0F172A;color:#fff;padding:20px;text-align:center;">
        <h1 style="margin:0;font-size:22px;">Electro<span style="color:#F97316;">Mart</span></h1>
      </div>
      <div style="padding:24px;color:#1E293B;">
        <h2 style="color:#2563EB;margin-top:0;">${escapeHtml(statusTitle)}</h2>
        <p>Hi <strong>${escapeHtml(order.customerName || "Customer")}</strong>,</p>
        <p>Your order <strong>${escapeHtml(order.orderId)}</strong> is now: <strong>${escapeHtml(order.status)}</strong>.</p>
        <div style="background:#F8FAFC;padding:14px;border-radius:8px;margin:16px 0;">
          <p style="margin:0 0 8px;"><strong>Order Amount:</strong> ₹${Number(order.totalAmount || 0).toLocaleString("en-IN")}</p>
          <p style="margin:0 0 8px;"><strong>Payment Method:</strong> ${escapeHtml(order.paymentMethod || "N/A")}</p>
          <p style="margin:0 0 8px;"><strong>Payment Status:</strong> ${escapeHtml(order.paymentStatus || "N/A")}</p>
          <p style="margin:0;"><strong>Delivery Address:</strong> ${escapeHtml(order.address?.street)}, ${escapeHtml(order.address?.city)}, ${escapeHtml(order.address?.state)} - ${escapeHtml(order.address?.pincode)}</p>
        </div>
        <p><strong>Items:</strong></p>
        <ul>${itemsHtml}</ul>
        <p style="margin-top:20px;font-size:13px;color:#64748B;">Thank you for shopping with ElectroMart!</p>
      </div>
    </div>
  `;
}

async function buildCheckoutOrder(request, addressId, couponCode = "") {
  const uid = request.auth?.uid;
  if (!uid || typeof addressId !== "string" || !addressId.trim()) {
    throw new HttpsError("invalid-argument", "Select a delivery address.");
  }

  const [cartSnap, addressSnap] = await Promise.all([
    db.collection("carts").doc(uid).get(),
    db.collection("addresses").doc(addressId).get()
  ]);
  if (!addressSnap.exists || addressSnap.data().userId !== uid) {
    throw new HttpsError("permission-denied", "Delivery address does not belong to this account.");
  }

  const cartItems = cartSnap.data()?.items || [];
  if (!Array.isArray(cartItems) || cartItems.length < 1 || cartItems.length > 30) {
    throw new HttpsError("failed-precondition", "Your cart is empty or contains too many items.");
  }
  const productIds = cartItems.map((item) => item.productId);
  if (productIds.some((id) => typeof id !== "string" || !id) || new Set(productIds).size !== productIds.length) {
    throw new HttpsError("invalid-argument", "Cart contains invalid or duplicate products.");
  }
  const productRefs = productIds.map((id) => db.collection("products").doc(id));
  const productSnaps = await db.getAll(...productRefs);
  let subtotal = 0;
  const items = cartItems.map((item, index) => {
    const product = productSnaps[index].data();
    const quantity = Number(item.quantity);
    if (!product || product.active === false || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new HttpsError("failed-precondition", "A cart item is unavailable or has an invalid quantity.");
    }
    const stock = Number(product.stock || 0);
    if (stock < quantity) {
      throw new HttpsError("failed-precondition", "Insufficient stock available.");
    }
    const regularPrice = Number(product.price);
    const salePrice = Number(product.discountPrice);
    const price = salePrice > 0 && salePrice < regularPrice ? salePrice : regularPrice;
    if (!Number.isFinite(price) || price <= 0) {
      throw new HttpsError("failed-precondition", "A product has an invalid price.");
    }
    subtotal += price * quantity;
    return {
      productId: productIds[index],
      name: String(product.name || "Product"),
      price,
      image: product.images?.[0] || product.image || "",
      quantity,
      stock
    };
  });

  let discount = 0;
  const code = String(couponCode || "").trim().toUpperCase();
  if (code) {
    const couponSnap = await db.collection("coupons").where("code", "==", code).where("active", "==", true).limit(1).get();
    if (couponSnap.empty) throw new HttpsError("failed-precondition", "Coupon is invalid or inactive.");
    const coupon = couponSnap.docs[0].data();
    const value = Number(coupon.value);
    if (!Number.isFinite(value) || value < 0 || (coupon.type === "percent" && value > 100)) {
      throw new HttpsError("failed-precondition", "Coupon has an invalid value.");
    }
    discount = coupon.type === "percent"
      ? Math.round((subtotal * value) / 100)
      : Math.min(subtotal, value);
  }
  const shipping = subtotal >= 999 ? 0 : 99;
  const totalAmount = Math.max(0, subtotal - discount + shipping);
  if (totalAmount <= 0) throw new HttpsError("failed-precondition", "Order total must be greater than zero.");

  const orderId = `ORD-${Date.now()}-${crypto.randomBytes(5).toString("hex")}`;
  const nowIso = new Date().toISOString();
  const address = addressSnap.data();
  return {
    orderId,
    amountPaise: Math.round(totalAmount * 100),
    productRefs,
    deliveryOtp: String(crypto.randomInt(1000, 10000)),
    orderData: {
      orderId,
      userId: uid,
      customerName: address.fullName || "Customer",
      customerEmail: request.auth.token.email || "",
      customerMobile: address.mobile || "",
      address,
      items,
      subtotal,
      discount,
      shipping,
      totalAmount,
      status: "Order Placed",
      trackingNumber: `ELM${crypto.randomBytes(6).toString("hex").toUpperCase()}`,
      courierName: "ElectroMart Express",
      estimatedDelivery: new Date(Date.now() + 4 * 86400000).toISOString(),
      deliveryAgentName: "",
      deliveryAgentPhone: "",
      currentLocation: "Order Received — Fulfillment Center",
      statusHistory: [{
        status: "Order Placed", timestamp: nowIso, location: "Online Store",
        note: "Order received and preparing for confirmation."
      }]
    }
  };
}

function verifyDisplayedTotal(checkout, expectedTotal) {
  if (!Number.isFinite(Number(expectedTotal)) ||
      Math.round(Number(expectedTotal) * 100) !== checkout.amountPaise) {
    throw new HttpsError("failed-precondition", "Checkout total changed. Refresh the page and review the amount.");
  }
}

async function finalizePaidOrder({ uid, orderId, paymentId, razorpayOrderId, qrId = "", paymentMethod, orderData, deliveryOtp }) {
  const { deliveryOtp: legacyOtp, ...publicOrderData } = orderData;
  const otpCode = deliveryOtp || legacyOtp || String(crypto.randomInt(1000, 10000));
  const paymentRef = db.collection("payments").doc(paymentId);
  const orderRef = db.collection("orders").doc(orderId);
  const cartRef = db.collection("carts").doc(uid);
  const otpRef = db.collection("deliveryOtps").doc(orderId);
  const productRefs = (orderData.items || []).map((item) => db.collection("products").doc(item.productId));
  const notificationRef = db.collection("notifications").doc();

  return db.runTransaction(async (transaction) => {
    const [paymentSnap, orderSnap, cartSnap] = await Promise.all([
      transaction.get(paymentRef), transaction.get(orderRef), transaction.get(cartRef)
    ]);
    const productSnaps = await Promise.all(productRefs.map((ref) => transaction.get(ref)));
    if (paymentSnap.exists) {
      const existing = paymentSnap.data();
      if (existing.userId !== uid || existing.orderId !== orderId) {
        throw new HttpsError("permission-denied", "Payment was already used for another order.");
      }
      return { success: true, orderId, alreadyProcessed: true };
    }
    if (orderSnap.exists) throw new HttpsError("already-exists", "Order already exists.");

    const needsStockReview = productSnaps.some((snap, index) =>
      !snap.exists || Number(snap.data().stock || 0) < Number(orderData.items[index].quantity)
    );
    const status = needsStockReview ? "Stock Review" : "Order Placed";
    transaction.create(paymentRef, {
      paymentId, razorpayOrderId: razorpayOrderId || "", qrId: qrId || "",
      orderId, userId: uid, amount: Number(orderData.totalAmount || 0),
      paymentMethod: paymentMethod || "RAZORPAY", status: "Paid",
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    transaction.create(orderRef, {
      ...publicOrderData,
      userId: uid, orderId, paymentMethod: paymentMethod || "RAZORPAY",
      paymentStatus: "Paid", paymentId, razorpayOrderId: razorpayOrderId || "",
      status, fulfillmentHold: needsStockReview,
      stockDeducted: !needsStockReview,
      stockRestored: false,
      statusHistory: [{
        status, timestamp: new Date().toISOString(), location: "Online Store",
        note: needsStockReview
          ? "Payment captured. Stock review required before fulfillment."
          : `Payment verified securely via Razorpay (${paymentId}).`
      }],
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
    transaction.create(otpRef, { userId: uid, code: otpCode });
    if (!needsStockReview) {
      productRefs.forEach((ref, index) => {
        transaction.update(ref, {
          stock: admin.firestore.FieldValue.increment(-Number(orderData.items[index].quantity))
        });
      });
    }
    const currentItems = cartSnap.data()?.items || [];
    if (currentItems.length === orderData.items.length && currentItems.every((item, index) =>
      item.productId === orderData.items[index].productId &&
      Number(item.quantity) === Number(orderData.items[index].quantity))) {
      transaction.set(cartRef, { items: [], updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    }
    transaction.create(notificationRef, {
      userId: uid, orderId,
      title: needsStockReview ? "Payment Received — Stock Review" : "Payment Successful",
      message: needsStockReview
        ? `Payment received for ${orderId}. We are reviewing stock before fulfillment.`
        : `Payment verified for order ${orderId} (₹${Number(orderData.totalAmount || 0).toLocaleString("en-IN")}).`,
      read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    return { success: true, orderId, stockReview: needsStockReview };
  });
}

async function placeLocalOrder(request, isDemo) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
  const idempotencyKey = String(request.data?.idempotencyKey || "");
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(idempotencyKey)) {
    throw new HttpsError("invalid-argument", "A valid checkout attempt is required.");
  }
  const uid = request.auth.uid;
  const attemptRef = db.collection("checkoutAttempts").doc(`${uid}_${idempotencyKey}`);
  const priorAttempt = await attemptRef.get();
  if (priorAttempt.exists) return { orderId: priorAttempt.data().orderId, alreadyProcessed: true };
  const allowedMethods = ["RAZORPAY", "UPI", "QR", "CREDIT_CARD", "DEBIT_CARD", "NETBANKING", "WALLET", "EMI"];
  const paymentMethod = isDemo ? String(request.data?.paymentMethod || "") : "COD";
  if (isDemo && !allowedMethods.includes(paymentMethod)) {
    throw new HttpsError("invalid-argument", "Invalid payment method.");
  }
  const paymentStatus = isDemo && request.data?.paymentStatus === "Pending" ? "Pending" : isDemo ? "Paid" : "Pending";
  const checkout = await buildCheckoutOrder(request, request.data?.addressId, request.data?.couponCode);
  verifyDisplayedTotal(checkout, request.data?.expectedTotal);
  const cartRef = db.collection("carts").doc(uid);
  const orderRef = db.collection("orders").doc(checkout.orderId);
  const otpRef = db.collection("deliveryOtps").doc(checkout.orderId);
  const notificationRef = db.collection("notifications").doc();

  await db.runTransaction(async (transaction) => {
    const attemptSnap = await transaction.get(attemptRef);
    if (attemptSnap.exists) return;
    const cartSnap = await transaction.get(cartRef);
    const productSnaps = await Promise.all(checkout.productRefs.map((ref) => transaction.get(ref)));
    const currentCart = cartSnap.data()?.items || [];
    if (currentCart.length !== checkout.orderData.items.length ||
        currentCart.some((item, index) => item.productId !== checkout.orderData.items[index].productId ||
          Number(item.quantity) !== checkout.orderData.items[index].quantity)) {
      throw new HttpsError("failed-precondition", "Cart changed. Refresh checkout and try again.");
    }
    productSnaps.forEach((snap, index) => {
      const product = snap.data();
      const item = checkout.orderData.items[index];
      if (!product || product.active === false || Number(product.stock || 0) < item.quantity) {
        throw new HttpsError("failed-precondition", "Insufficient stock available.");
      }
      const sale = Number(product.discountPrice);
      const regular = Number(product.price);
      const currentPrice = sale > 0 && sale < regular ? sale : regular;
      if (currentPrice !== item.price) {
        throw new HttpsError("failed-precondition", "Product price changed. Refresh checkout and try again.");
      }
    });

    transaction.create(orderRef, {
      ...checkout.orderData,
      paymentMethod,
      paymentStatus,
      paymentId: isDemo ? String(request.data?.txnRef || "") : "",
      isDemo,
      demoMeta: isDemo && typeof request.data?.demoMeta === "object" ? request.data.demoMeta : {},
      stockDeducted: true,
      stockRestored: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
    transaction.create(otpRef, { userId: uid, code: checkout.deliveryOtp });
    checkout.productRefs.forEach((ref, index) => {
      transaction.update(ref, { stock: admin.firestore.FieldValue.increment(-checkout.orderData.items[index].quantity) });
    });
    transaction.set(cartRef, { items: [], updatedAt: admin.firestore.FieldValue.serverTimestamp() });
    transaction.create(attemptRef, { userId: uid, orderId: checkout.orderId, createdAt: admin.firestore.FieldValue.serverTimestamp() });
    transaction.create(notificationRef, {
      userId: uid,
      orderId: checkout.orderId,
      title: paymentStatus === "Paid" ? "Payment Successful" : "Order Placed",
      message: `Your order ${checkout.orderId} has been placed.`,
      read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
  });
  const completedAttempt = await attemptRef.get();
  return { orderId: completedAttempt.data().orderId };
}

exports.placeCodOrder = onCall((request) => placeLocalOrder(request, false));
exports.placeDemoOrder = onCall((request) => placeLocalOrder(request, true));

exports.cancelOrder = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
  const orderId = String(request.data?.orderId || "").trim();
  const reason = String(request.data?.reason || "Changed my mind").trim().slice(0, 300);
  if (!orderId) throw new HttpsError("invalid-argument", "Order ID is required.");
  const orderRef = db.collection("orders").doc(orderId);
  const notificationRef = db.collection("notifications").doc();
  const result = await db.runTransaction(async (transaction) => {
    const orderSnap = await transaction.get(orderRef);
    if (!orderSnap.exists) throw new HttpsError("not-found", "Order not found.");
    const order = orderSnap.data();
    const isAdmin = request.auth.token.admin === true;
    if (order.userId !== request.auth.uid && !isAdmin) {
      throw new HttpsError("permission-denied", "This order belongs to another account.");
    }
    if (order.status === "Cancelled") return { orderId, alreadyCancelled: true };
    if (!isAdmin && !["Order Placed", "Order Confirmed", "Processing"].includes(order.status)) {
      throw new HttpsError("failed-precondition", "This order can no longer be cancelled online.");
    }
    if (["Delivered", "Returned", "Refunded"].includes(order.status)) {
      throw new HttpsError("failed-precondition", "Delivered orders cannot be cancelled.");
    }
    const items = order.items || [];
    const refs = [...new Set(items.map((item) => item.productId))].map((id) => db.collection("products").doc(id));
    if (order.stockDeducted === true && order.stockRestored !== true) {
      const snaps = await Promise.all(refs.map((ref) => transaction.get(ref)));
      if (snaps.some((snap) => !snap.exists)) {
        throw new HttpsError("failed-precondition", "A product is missing; stock could not be restored.");
      }
      const quantities = new Map();
      for (const item of items) quantities.set(item.productId, (quantities.get(item.productId) || 0) + Number(item.quantity || 0));
      refs.forEach((ref) => transaction.update(ref, { stock: admin.firestore.FieldValue.increment(quantities.get(ref.id)) }));
    }
    transaction.update(orderRef, {
      status: "Cancelled", cancelReason: reason || "Changed my mind", currentLocation: "Cancelled",
      stockRestored: order.stockDeducted === true || order.stockRestored === true,
      statusHistory: admin.firestore.FieldValue.arrayUnion({
        status: "Cancelled", timestamp: new Date().toISOString(), location: "Online Store",
        note: `Cancelled: ${reason || "Changed my mind"}`
      }),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
    transaction.create(notificationRef, {
      userId: order.userId, orderId,
      title: "Order Cancelled", message: `Your order ${orderId} has been cancelled.`, read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
    return { orderId, stockRestored: order.stockDeducted === true && order.stockRestored !== true };
  });
  return result;
});

exports.completeDelivery = onCall(async (request) => {
  if (!request.auth) throw new HttpsError("unauthenticated", "Authentication required.");
  const { orderId, otp } = request.data || {};
  if (typeof orderId !== "string" || typeof otp !== "string" || !/^\d{4}$/.test(otp)) {
    throw new HttpsError("invalid-argument", "Order ID and 4-digit delivery code are required.");
  }
  const isAdmin = request.auth.token.admin === true;
  const partnerSnap = isAdmin ? null : await db.collection("deliveryPartners").doc(request.auth.uid).get();
  if (!isAdmin && request.auth.token.delivery !== true &&
      (!partnerSnap?.exists || partnerSnap.data().active !== true)) {
    throw new HttpsError("permission-denied", "Active delivery partner access required.");
  }

  const orderRef = db.collection("orders").doc(orderId);
  const otpRef = db.collection("deliveryOtps").doc(orderId);
  const notificationRef = db.collection("notifications").doc();
  await db.runTransaction(async (transaction) => {
    const [snap, otpSnap] = await Promise.all([transaction.get(orderRef), transaction.get(otpRef)]);
    if (!snap.exists || snap.data().status !== "Out for Delivery") {
      throw new HttpsError("failed-precondition", "Order is not out for delivery.");
    }
    const order = snap.data();
    if (!isAdmin && order.assignedRiderUid && order.assignedRiderUid !== request.auth.uid) {
      throw new HttpsError("permission-denied", "This order is assigned to another delivery partner.");
    }
    if (String(otpSnap.data()?.code || order.deliveryOtp || "") !== otp) {
      throw new HttpsError("permission-denied", "Incorrect delivery code.");
    }
    const updates = {
      status: "Delivered",
      currentLocation: `${order.address?.city || "Customer"} — Delivered`,
      statusHistory: admin.firestore.FieldValue.arrayUnion({
        status: "Delivered", timestamp: new Date().toISOString(),
        location: order.address?.city || "Customer Doorstep",
        note: "Delivered and verified with the customer code."
      }),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };
    if (order.paymentMethod === "COD") updates.paymentStatus = "Paid";
    transaction.update(orderRef, updates);
    transaction.create(notificationRef, {
      userId: order.userId, orderId,
      title: "Order Delivered",
      message: `Your order ${orderId} has been delivered.`,
      read: false,
      createdAt: admin.firestore.FieldValue.serverTimestamp()
    });
  });
  return { success: true, orderId };
});

exports.createRazorpayOrder = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }

  const { addressId, couponCode, paymentMethod } = request.data || {};
  const checkout = await buildCheckoutOrder(request, addressId, couponCode);
  verifyDisplayedTotal(checkout, request.data?.expectedTotal);
  const { keyId, client } = getRazorpayClient();

  const rzpOrder = await client.orders.create({
    amount: checkout.amountPaise,
    currency: "INR",
    receipt: checkout.orderId.slice(0, 40),
    notes: {
      orderId: checkout.orderId,
      userId: request.auth.uid,
      paymentMethod: String(paymentMethod || "RAZORPAY")
    }
  });

  await db.collection("pendingRazorpayOrders").doc(checkout.orderId).create({
    orderId: checkout.orderId,
    userId: request.auth.uid,
    razorpayOrderId: rzpOrder.id,
    amountPaise: checkout.amountPaise,
    orderData: checkout.orderData,
    deliveryOtp: checkout.deliveryOtp,
    paymentMethod: String(paymentMethod || "RAZORPAY"),
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  });

  return {
    orderId: checkout.orderId,
    razorpayOrderId: rzpOrder.id,
    amount: rzpOrder.amount,
    currency: rzpOrder.currency,
    keyId
  };
});

exports.verifyRazorpayPayment = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }

  const {
    orderId,
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature
  } = request.data || {};

  if (!orderId || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
    throw new HttpsError("invalid-argument", "Incomplete payment verification payload.");
  }

  const pendingSnap = await db.collection("pendingRazorpayOrders").doc(orderId).get();
  const pending = pendingSnap.data();
  if (!pending || pending.userId !== request.auth.uid || pending.razorpayOrderId !== razorpay_order_id) {
    throw new HttpsError("permission-denied", "Payment does not match this order or account.");
  }
  const { keySecret, client } = getRazorpayClient();

  const body = `${pending.razorpayOrderId}|${razorpay_payment_id}`;
  const expectedSignature = crypto
    .createHmac("sha256", keySecret)
    .update(body)
    .digest("hex");

  const sigBuffer = Buffer.from(String(razorpay_signature));
  const expectedBuffer = Buffer.from(expectedSignature);
  if (sigBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(sigBuffer, expectedBuffer)) {
    throw new HttpsError("permission-denied", "Invalid Razorpay payment signature.");
  }

  const payment = await client.payments.fetch(razorpay_payment_id);
  if (payment.order_id !== pending.razorpayOrderId || payment.status !== "captured" ||
      Number(payment.amount) !== Number(pending.amountPaise) || payment.currency !== "INR") {
    throw new HttpsError("failed-precondition", "Payment is not captured for the expected order amount.");
  }

  return finalizePaidOrder({
    uid: request.auth.uid,
    orderId: pending.orderId,
    paymentId: razorpay_payment_id,
    razorpayOrderId: pending.razorpayOrderId,
    paymentMethod: pending.paymentMethod,
    orderData: pending.orderData,
    deliveryOtp: pending.deliveryOtp
  });
});

exports.createRazorpayQrOrder = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }

  const { addressId, couponCode } = request.data || {};
  const checkout = await buildCheckoutOrder(request, addressId, couponCode);
  verifyDisplayedTotal(checkout, request.data?.expectedTotal);
  const { keyId, client } = getRazorpayClient();
  const amountPaise = checkout.amountPaise;
  const closeBy = Math.floor(Date.now() / 1000) + 15 * 60; // 15 minutes expiry

  const qr = await client.qrCode.create({
    type: "upi_qr",
    name: `ElectroMart ${checkout.orderId.slice(-8)}`,
    usage: "single_use",
    fixed_amount: true,
    payment_amount: amountPaise,
    description: `Payment for ElectroMart Order ${checkout.orderId}`,
    close_by: closeBy,
    notes: {
      orderId: checkout.orderId,
      userId: request.auth.uid
    }
  });

  // Save pending QR session on server so verification uses server-stored orderData
  await db.collection("pendingQrOrders").doc(qr.id).set({
    qrId: qr.id,
    orderId: checkout.orderId,
    userId: request.auth.uid,
    amountPaise,
    closeBy,
    status: "pending",
    orderData: checkout.orderData,
    deliveryOtp: checkout.deliveryOtp,
    createdAt: admin.firestore.FieldValue.serverTimestamp()
  });

  return {
    orderId: checkout.orderId,
    qrId: qr.id,
    imageUrl: qr.image_url,
    amount: amountPaise,
    closeBy,
    keyId
  };
});

exports.checkRazorpayQrStatus = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Authentication required.");
  }

  const { qrId } = request.data || {};
  if (!qrId) {
    throw new HttpsError("invalid-argument", "qrId is required.");
  }

  const pendingRef = db.collection("pendingQrOrders").doc(qrId);
  const pendingSnap = await pendingRef.get();
  if (!pendingSnap.exists) {
    throw new HttpsError("not-found", "QR payment session not found.");
  }

  const pending = pendingSnap.data();
  if (pending.userId !== request.auth.uid) {
    throw new HttpsError("permission-denied", "Not authorized to inspect this payment session.");
  }

  if (pending.status === "paid") {
    return { status: "paid", orderId: pending.orderId, paymentId: pending.paymentId || "" };
  }

  const { client } = getRazorpayClient();
  const paymentsRes = await client.qrCode.fetchAllPayments(qrId, { count: 10 });
  const captured = (paymentsRes?.items || []).find(
    (p) => p.status === "captured" && Number(p.amount) === Number(pending.amountPaise) && p.currency === "INR"
  );

  if (!captured) {
    const qrInfo = await client.qrCode.fetch(qrId);
    const expired = qrInfo.status === "closed" && Number(qrInfo.payments_count_received || 0) === 0;
    return { status: expired ? "expired" : "pending" };
  }

  await finalizePaidOrder({
    uid: request.auth.uid,
    orderId: pending.orderId,
    paymentId: captured.id,
    razorpayOrderId: captured.order_id || "",
    qrId,
    paymentMethod: "QR (RAZORPAY UPI)",
    orderData: pending.orderData,
    deliveryOtp: pending.deliveryOtp
  });

  await pendingRef.set(
    {
      status: "paid",
      paymentId: captured.id,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  return { status: "paid", orderId: pending.orderId, paymentId: captured.id };
});

async function sendBrevoApiEmail({ to, toName, subject, htmlContent }) {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.SENDER_EMAIL || process.env.BREVO_SENDER_EMAIL || process.env.EMAIL_USER;
  const senderName = process.env.SENDER_NAME || "ElectroMart Orders";
  if (!apiKey || !senderEmail) {
    throw new Error("BREVO_API_KEY and SENDER_EMAIL must be configured in functions/.env");
  }
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "accept": "application/json",
      "api-key": apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: to, ...(toName ? { name: toName } : {}) }],
      subject,
      htmlContent
    })
  });
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Brevo API error ${response.status}: ${errText}`);
  }
  return response.json();
}

exports.sendWelcomeEmail = onDocumentCreated("users/{userId}", async (event) => {
  const user = event.data?.data();
  if (!user?.email) return;

  const subject = "Welcome to ElectroMart!";
  const html = `<h2>Welcome, ${escapeHtml(user.fullName || "Customer")}!</h2><p>Your ElectroMart account has been created successfully. Happy shopping!</p>`;

  if (process.env.BREVO_API_KEY) {
    await sendBrevoApiEmail({ to: user.email, toName: user.fullName || "Customer", subject, htmlContent: html });
    return;
  }
  if (!process.env.EMAIL_USER) return;

  const transporter = getTransporter();
  await transporter.sendMail({
    from: `"ElectroMart" <${process.env.EMAIL_USER}>`,
    to: user.email,
    subject,
    html
  });
});

exports.sendOrderStatusEmail = onDocumentWritten("orders/{orderId}", async (event) => {
  const after = event.data?.after?.data();
  const before = event.data?.before?.data();
  if (!after || !after.customerEmail) return;

  const newStatus = after.status;
  if (before && before.status === newStatus) return;

  const logId = `${after.orderId}_${newStatus.replace(/\s+/g, "_")}`;
  const logRef = db.collection("emailLogs").doc(logId);
  const logSnap = await logRef.get();
  if (logSnap.exists) return;

  const subject = `Order ${after.orderId} — ${newStatus}`;
  const html = buildOrderEmailHtml(after, `Order Update: ${newStatus}`);

  if (process.env.BREVO_API_KEY) {
    await sendBrevoApiEmail({ to: after.customerEmail, toName: after.customerName || "Customer", subject, htmlContent: html });
  } else if (process.env.EMAIL_USER) {
    const transporter = getTransporter();
    await transporter.sendMail({
      from: `"ElectroMart Orders" <${process.env.EMAIL_USER}>`,
      to: after.customerEmail,
      subject,
      html
    });
  } else {
    return;
  }

  await logRef.set({
    orderId: after.orderId,
    status: newStatus,
    sentTo: after.customerEmail,
    sentAt: admin.firestore.FieldValue.serverTimestamp()
  });
});

exports.sendTestEmail = onCall(async (request) => {
  if (!request.auth || (request.auth.token.admin !== true && request.auth.token.role !== "super_admin")) {
    throw new HttpsError("permission-denied", "Super Admin or Admin access is required.");
  }
  const to = String(request.data?.to || request.auth.token.email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    throw new HttpsError("invalid-argument", "Provide a valid recipient email address.");
  }
  const now = new Date().toISOString();
  const subject = `ElectroMart Test Email — ${now}`;
  const htmlContent = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
    <div style="background:#0f172a;color:#fff;padding:18px 24px;font-size:20px;font-weight:800;">Electro<span style="color:#38bdf8;">Mart</span></div>
    <div style="padding:24px;color:#1e293b;">
      <h2 style="margin-top:0;color:#2563eb;">Email Integration Verified</h2>
      <p>This test email was sent automatically from Firebase Cloud Functions using the Brevo API.</p>
      <p><strong>Timestamp:</strong> ${escapeHtml(now)}</p>
      <p><strong>Sent by:</strong> ${escapeHtml(request.auth.token.email || "Super Admin")}</p>
    </div>
  </div>`;
  const result = await sendBrevoApiEmail({ to, toName: "ElectroMart Admin", subject, htmlContent });
  return { success: true, to, messageId: result?.messageId || "" };
});
