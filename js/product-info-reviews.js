import { auth, db } from "./firebase-config.js";
import { escapeHtml } from "./escape.js";
import { franchiseLogoDataUrl } from "./franchise/logo-generator.js";
import { showToast } from "./navbar.js?v=20261231-align1";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const STAR_LABELS = {
  1: "Terrible",
  2: "Poor",
  3: "Average",
  4: "Good",
  5: "Excellent"
};

const STAR_PATH = "M12 2.2l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.1l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.2z";

// Live cache of all visible reviews grouped by productId
const reviewsByProduct = new Map();
let globalListenerStarted = false;
let globalListenerFailed = false;
const cacheSubscribers = new Set();
let modalState = null;

export function renderStarsSvg(rating = 0, size = 14) {
  const value = Math.max(0, Math.min(5, Number(rating) || 0));
  let out = `<span class="em-stars" aria-label="${value.toFixed(1)} out of 5 stars" role="img">`;
  for (let i = 1; i <= 5; i++) {
    const fill = value >= i ? 1 : value > i - 1 ? value - (i - 1) : 0;
    if (fill >= 0.99) {
      out += `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}" fill="#f59e0b"/></svg>`;
    } else if (fill <= 0.01) {
      out += `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}" fill="#cbd5e1"/></svg>`;
    } else {
      const pct = Math.round(fill * 100);
      const gid = `emst${i}${pct}${size}`;
      out += `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="${gid}"><stop offset="${pct}%" stop-color="#f59e0b"/><stop offset="${pct}%" stop-color="#cbd5e1"/></linearGradient></defs><path d="${STAR_PATH}" fill="url(#${gid})"/></svg>`;
    }
  }
  return out + `</span>`;
}

export function franchiseBadgeHtml(product) {
  if (!product?.franchiseId && !product?.franchiseCode) return "";
  const label = product.franchiseCode || "Franchise";
  const logo = franchiseLogoDataUrl(
    {
      franchiseName: label,
      franchiseId: product.franchiseCode || product.franchiseId || ""
    },
    true
  );
  return `<span class="em-franchise-badge" title="Franchise Partner: ${escapeHtml(label)}">
    <img src="${logo}" alt="${escapeHtml(label)}" />
    ${escapeHtml(label)}
  </span>`;
}

export function extractWarranty(product) {
  if (!product) return "";
  if (product.warranty && String(product.warranty).trim()) return String(product.warranty).trim();
  if (product.specifications && typeof product.specifications === "object") {
    for (const [k, v] of Object.entries(product.specifications)) {
      if (k.toLowerCase().includes("warranty") && v != null && String(v).trim()) {
        return String(v).trim();
      }
    }
  }
  return "";
}

export function extractKeyFeatures(product, limit = 5) {
  if (!product) return [];
  const items = [];
  if (Array.isArray(product.features)) {
    for (const f of product.features) {
      const t = String(f || "").trim();
      if (t) items.push(t);
    }
  }
  if (items.length < 3 && product.specifications && typeof product.specifications === "object") {
    for (const [k, v] of Object.entries(product.specifications)) {
      if (items.length >= limit) break;
      const val = String(v ?? "").trim();
      if (val && !items.some((x) => x.toLowerCase().includes(k.toLowerCase()))) {
        items.push(`${k}: ${val}`);
      }
    }
  }
  if (items.length < 3 && product.description) {
    const parts = String(product.description)
      .split(/[•;\n]|,(?=\s*[A-Za-z0-9])|\.(?=\s+)/)
      .map((s) => s.trim().replace(/^[-*]\s*/, ""))
      .filter((s) => s.length >= 6 && s.length <= 95);
    for (const part of parts) {
      if (items.length >= limit) break;
      if (!items.some((x) => x.toLowerCase() === part.toLowerCase())) {
        items.push(part);
      }
    }
  }
  return items.slice(0, limit);
}

export function extractTopSpecs(product, limit = 4) {
  const entries = [];
  if (product?.specifications && typeof product.specifications === "object") {
    for (const [k, v] of Object.entries(product.specifications)) {
      const val = String(v ?? "").trim();
      if (val) entries.push([k, val]);
    }
  }
  if (entries.length < 2) {
    if (product?.brand) entries.push(["Brand", product.brand]);
    if (product?.category) entries.push(["Category", product.category]);
    if (product?.sku) entries.push(["SKU", product.sku]);
  }
  return entries.slice(0, limit);
}

export function formatReviewDate(ts) {
  if (!ts) return "Just now";
  const date = typeof ts.toDate === "function" ? ts.toDate() : ts.seconds ? new Date(ts.seconds * 1000) : new Date(ts);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function timestampMs(ts) {
  if (!ts) return 0;
  if (typeof ts.toMillis === "function") return ts.toMillis();
  if (ts.seconds) return ts.seconds * 1000;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function computeReviewStats(reviews = []) {
  const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  let sum = 0;
  let total = 0;
  for (const r of reviews) {
    const rating = Math.round(Number(r.rating || 0));
    if (rating >= 1 && rating <= 5) {
      counts[rating]++;
      sum += rating;
      total++;
    }
  }
  const average = total > 0 ? sum / total : 0;
  const percents = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
  for (let s = 1; s <= 5; s++) {
    percents[s] = total > 0 ? Math.round((counts[s] / total) * 100) : 0;
  }
  return { average, total, counts, percents };
}

export function getReviewsForProduct(productId) {
  return reviewsByProduct.get(productId) || [];
}

function notifySubscribers() {
  for (const fn of cacheSubscribers) {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  }
  hydrateAllCardReviews();
  if (modalState) renderModalReviewsBody();
}

export function startGlobalReviewsListener() {
  if (globalListenerStarted) return;
  globalListenerStarted = true;
  try {
    const q = query(collection(db, "reviews"), where("hidden", "==", false));
    onSnapshot(
      q,
      (snap) => {
        globalListenerFailed = false;
        reviewsByProduct.clear();
        for (const d of snap.docs) {
          const data = { id: d.id, ...d.data() };
          const pid = data.productId;
          if (!pid) continue;
          if (!reviewsByProduct.has(pid)) reviewsByProduct.set(pid, []);
          reviewsByProduct.get(pid).push(data);
        }
        // Sort newest first inside each product group
        for (const [, list] of reviewsByProduct) {
          list.sort((a, b) => timestampMs(b.createdAt) - timestampMs(a.createdAt));
        }
        notifySubscribers();
      },
      () => {
        globalListenerFailed = true;
      }
    );
  } catch {
    globalListenerFailed = true;
  }
}

export function subscribeToReviews(callback) {
  cacheSubscribers.add(callback);
  startGlobalReviewsListener();
  return () => cacheSubscribers.delete(callback);
}

/**
 * Renders the Product Information + Compact Reviews block directly below
 * every product image, title, and price.
 */
export function renderCardInfoAndReviews(product) {
  const stock = Number(product.stock ?? 0);
  const warranty = extractWarranty(product);
  const features = extractKeyFeatures(product, 4);
  const specs = extractTopSpecs(product, 4);
  const desc = String(product.description || "").trim();
  const stockChip =
    stock <= 0
      ? `<span class="em-meta-chip is-outstock">Out of Stock</span>`
      : stock <= 5
        ? `<span class="em-meta-chip is-lowstock">Only ${stock} left</span>`
        : `<span class="em-meta-chip is-instock">In Stock (${stock})</span>`;

  const infoHtml = `
    <div class="product-card-info">
      ${desc ? `<p class="em-card-desc">${escapeHtml(desc)}</p>` : ""}
      <div class="em-card-meta-chips">
        ${stockChip}
        ${warranty ? `<span class="em-meta-chip is-warranty" title="Warranty">Warranty: ${escapeHtml(warranty)}</span>` : ""}
      </div>
      ${
        features.length
          ? `<ul class="em-feature-list">${features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>`
          : ""
      }
      ${
        specs.length
          ? `<div class="em-specs-mini">${specs
              .map(
                ([k, v]) =>
                  `<div class="em-spec-pill" title="${escapeHtml(`${k}: ${v}`)}"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`
              )
              .join("")}</div>`
          : ""
      }
    </div>
  `;

  const reviewsHtml = renderCardReviewWidgetHtml(product.id);
  return `${infoHtml}<div class="em-card-reviews" data-reviews-for="${escapeHtml(product.id)}">${reviewsHtml}</div>`;
}

export function renderCardReviewWidgetHtml(productId) {
  const reviews = getReviewsForProduct(productId);
  const stats = computeReviewStats(reviews);
  const top = reviews[0] || null;
  const safeId = escapeHtml(productId);

  const miniBars = [5, 4, 3, 2, 1]
    .map(
      (star) =>
        `<div class="em-mini-bar-item" title="${star} star: ${stats.counts[star]} review${stats.counts[star] === 1 ? "" : "s"} (${stats.percents[star]}%)">
          <span>${star}★</span>
          <div class="em-mini-bar-track"><div class="em-mini-bar-fill" style="width:${stats.percents[star]}%"></div></div>
        </div>`
    )
    .join("");

  const snippetHtml = top
    ? `<div class="em-cr-snippet">
        <div class="em-cr-snippet-top">
          ${renderStarsSvg(top.rating, 11)}
          <span class="em-cr-snippet-author">${escapeHtml(top.userName || "Customer")}</span>
          ${top.verifiedPurchase && top.verifiedOrderId ? `<span class="em-verified-badge">✓ Verified Purchase</span>` : ""}
          ${top.demo === true ? `<span class="em-demo-badge">Demo</span>` : ""}
          <span class="em-cr-snippet-date">${escapeHtml(formatReviewDate(top.createdAt))}</span>
        </div>
        <p class="em-cr-snippet-text">${escapeHtml(top.comment || "")}</p>
        <div class="em-cr-snippet-meta">
          <span>Helpful: ${Number(top.helpfulCount || 0)}</span>
        </div>
      </div>`
    : `<p class="em-cr-empty">${globalListenerFailed ? "Reviews unavailable right now." : "No customer reviews yet. Be the first to review!"}</p>`;

  return `
    <div class="em-cr-head">
      <div class="em-cr-score">
        ${renderStarsSvg(stats.average, 13)}
        <strong>${stats.total > 0 ? stats.average.toFixed(1) : "0.0"}</strong>
        <span class="em-cr-count">(${stats.total} ${stats.total === 1 ? "review" : "reviews"})</span>
      </div>
    </div>
    <div class="em-mini-bars">${miniBars}</div>
    ${snippetHtml}
    <div class="em-cr-actions">
      <button type="button" class="em-cr-btn" data-open-reviews="${safeId}">View All Reviews</button>
      <button type="button" class="em-cr-btn is-primary" data-write-review="${safeId}">Write Review</button>
    </div>
  `;
}

export function hydrateAllCardReviews(root = document) {
  root.querySelectorAll(".em-card-reviews[data-reviews-for]").forEach((el) => {
    const pid = el.dataset.reviewsFor;
    if (pid) el.innerHTML = renderCardReviewWidgetHtml(pid);
  });
}

/**
 * Checks if the logged-in user has a non-cancelled order containing this product.
 * Matches firestore.rules isValidVerifiedPurchase() strictly.
 */
async function findVerifiedOrderId(userId, productId) {
  if (!userId || !productId) return null;
  try {
    const q = query(collection(db, "orders"), where("userId", "==", userId));
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const order = d.data();
      if (order.status === "Cancelled") continue;
      const items = Array.isArray(order.items) ? order.items : [];
      const hasItem = items.some((it) => it && (it.productId === productId || it.id === productId));
      if (hasItem) return d.id;
    }
  } catch {
    // User cannot read orders or offline
  }
  return null;
}

/**
 * Finds the user's existing review for this product (even if hidden by admin).
 * Avoids getDoc permission-denied when the review does not exist yet.
 */
async function findOwnReview(userId, productId) {
  if (!userId || !productId) return null;
  try {
    const q = query(collection(db, "reviews"), where("userId", "==", userId));
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      const data = d.data();
      if (data.productId === productId) return { id: d.id, ...data };
    }
  } catch {
    // Ignore errors
  }
  return null;
}

async function resolvePublicReviewerName(user) {
  if (!user) return "Customer";
  const authDisplay = String(user.displayName || "").trim();
  if (authDisplay) return authDisplay.slice(0, 80);
  try {
    const snap = await getDoc(doc(db, "users", user.uid));
    if (snap.exists()) {
      const profile = snap.data();
      const name = String(profile.fullName || profile.name || "").trim();
      if (name) return name.slice(0, 80);
    }
  } catch {
    // Keep anonymous fallback — never expose private email
  }
  return "ElectroMart Customer";
}

function initialsOf(name) {
  const clean = String(name || "C").trim();
  if (!clean) return "C";
  const parts = clean.split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : clean.slice(0, 2)).toUpperCase();
}

function sortAndFilterReviews(reviews, starFilter, sortBy) {
  let list = [...reviews];
  if (starFilter >= 1 && starFilter <= 5) {
    list = list.filter((r) => Math.round(Number(r.rating || 0)) === starFilter);
  }
  if (sortBy === "highest") {
    list.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0) || timestampMs(b.createdAt) - timestampMs(a.createdAt));
  } else if (sortBy === "lowest") {
    list.sort((a, b) => Number(a.rating || 0) - Number(b.rating || 0) || timestampMs(b.createdAt) - timestampMs(a.createdAt));
  } else if (sortBy === "helpful") {
    list.sort((a, b) => Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0) || timestampMs(b.createdAt) - timestampMs(a.createdAt));
  } else {
    list.sort((a, b) => timestampMs(b.createdAt) - timestampMs(a.createdAt));
  }
  return list;
}

/**
 * Full interactive Reviews & Form controller reusable on both Product Details Page and Card Modal.
 */
export function mountReviewsController(container, product, options = {}) {
  if (!container || !product?.id) return () => {};
  startGlobalReviewsListener();

  const state = {
    starFilter: 0,
    sortBy: "newest",
    selectedRating: 5,
    verifiedOrderId: null,
    ownReview: null,
    ownLookupDone: false,
    submitting: false,
    showAll: Boolean(options.showAllDefault)
  };

  async function refreshOwnState() {
    const user = auth.currentUser;
    if (!user) {
      state.ownReview = null;
      state.verifiedOrderId = null;
      state.ownLookupDone = true;
      render();
      return;
    }
    const [ownRev, verifiedId] = await Promise.all([
      findOwnReview(user.uid, product.id),
      findVerifiedOrderId(user.uid, product.id)
    ]);
    state.ownReview = ownRev;
    state.verifiedOrderId = verifiedId;
    if (ownRev) state.selectedRating = Number(ownRev.rating || 5);
    state.ownLookupDone = true;
    render();
  }

  function buildReviewCardHtml(r, currentUid) {
    const isOwn = Boolean(currentUid && r.userId === currentUid);
    const helpfulBy = Array.isArray(r.helpfulBy) ? r.helpfulBy : [];
    const hasVoted = Boolean(currentUid && helpfulBy.includes(currentUid));
    const reportedBy = Array.isArray(r.reportedBy) ? r.reportedBy : [];
    const hasReported = Boolean(currentUid && reportedBy.includes(currentUid));
    const author = r.userName || "ElectroMart Customer";

    return `
      <article class="em-rv-card ${isOwn ? "is-own" : ""}" data-review-id="${escapeHtml(r.id)}">
        <div class="em-rv-card-head">
          <div class="em-rv-author">
            <span class="em-rv-avatar" aria-hidden="true">${escapeHtml(initialsOf(author))}</span>
            <div>
              <div style="display:flex;align-items:center;gap:0.4rem;flex-wrap:wrap;">
                <strong style="font-size:0.88rem;color:#0f172a;">${escapeHtml(author)}</strong>
                ${r.verifiedPurchase && r.verifiedOrderId ? `<span class="em-verified-badge">✓ Verified Purchase</span>` : ""}
                ${r.demo === true ? `<span class="em-demo-badge">Demo Data</span>` : ""}
                ${isOwn ? `<span class="em-meta-chip" style="background:#dbeafe;color:#1d4ed8;border-color:#93c5fd;">Your Review</span>` : ""}
                ${r.hidden ? `<span class="em-status-pill is-hidden">Hidden by Admin</span>` : ""}
              </div>
              <div style="display:flex;align-items:center;gap:0.45rem;margin-top:0.15rem;">
                ${renderStarsSvg(r.rating, 14)}
                <span style="font-size:0.75rem;color:#64748b;">${escapeHtml(formatReviewDate(r.updatedAt || r.createdAt))}</span>
              </div>
            </div>
          </div>
        </div>
        ${r.title ? `<h4 class="em-rv-title">${escapeHtml(r.title)}</h4>` : ""}
        <p class="em-rv-comment">${escapeHtml(r.comment || "")}</p>
        <div class="em-rv-card-foot">
          ${
            !r.hidden
              ? `<button type="button" class="em-rv-action-btn ${hasVoted ? "is-active" : ""}" data-rv-helpful="${escapeHtml(r.id)}">
                  👍 Helpful (${Number(r.helpfulCount || 0)})
                </button>`
              : ""
          }
          ${
            isOwn
              ? `<button type="button" class="em-rv-action-btn" data-rv-edit>Edit</button>
                 <button type="button" class="em-rv-action-btn is-danger" data-rv-delete>Delete</button>`
              : !r.hidden
                ? `<button type="button" class="em-rv-action-btn" data-rv-report="${escapeHtml(r.id)}" ${hasReported ? "disabled" : ""}>
                    ${hasReported ? "Reported" : "Report"}
                  </button>`
                : ""
          }
        </div>
      </article>
    `;
  }

  function render() {
    const user = auth.currentUser;
    const publicReviews = getReviewsForProduct(product.id);
    // Merge user's own hidden review if not already in public list so owner can edit/delete
    const combined = [...publicReviews];
    if (state.ownReview && !combined.some((r) => r.id === state.ownReview.id)) {
      combined.unshift(state.ownReview);
    }
    const stats = computeReviewStats(publicReviews);
    const filtered = sortAndFilterReviews(combined, state.starFilter, state.sortBy);
    const visibleList = state.showAll ? filtered : filtered.slice(0, 5);
    const hiddenMoreCount = Math.max(0, filtered.length - visibleList.length);

    const barsHtml = [5, 4, 3, 2, 1]
      .map(
        (star) => `
        <button type="button" class="em-rv-bar-row ${state.starFilter === star ? "is-active" : ""}" data-rv-star-filter="${star}" aria-pressed="${state.starFilter === star}">
          <span style="font-weight:700;text-align:left;">${star} ★</span>
          <span class="em-rv-bar-track"><span class="em-rv-bar-fill is-star-${star}" style="width:${stats.percents[star]}%"></span></span>
          <span style="text-align:right;font-variant-numeric:tabular-nums;color:#64748b;">${stats.percents[star]}%</span>
        </button>`
      )
      .join("");

    const starPickerHtml = [1, 2, 3, 4, 5]
      .map(
        (s) =>
          `<button type="button" data-pick-star="${s}" aria-label="Rate ${s} out of 5 (${STAR_LABELS[s]})" title="${s} Stars — ${STAR_LABELS[s]}">
            <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}" fill="${s <= state.selectedRating ? "#f59e0b" : "#cbd5e1"}"/></svg>
          </button>`
      )
      .join("");

    const formHtml = !user
      ? `<div class="em-rv-form-card" style="text-align:center;">
          <h3 style="margin:0 0 0.35rem;font-size:1rem;color:#0f172a;">Share your review</h3>
          <p style="margin:0 0 0.8rem;font-size:0.86rem;color:#64748b;">Please sign in to rate this product and write a customer review.</p>
          <a href="login.html" class="btn btn-primary" style="display:inline-block;">Sign in to Review</a>
        </div>`
      : `<div class="em-rv-form-card" id="emReviewFormCard">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;flex-wrap:wrap;margin-bottom:0.7rem;">
            <h3 style="margin:0;font-size:1.02rem;color:#0f172a;">${state.ownReview ? "Edit Your Review" : "Write a Customer Review"}</h3>
            ${state.ownReview ? `<span class="em-meta-chip" style="background:#dbeafe;color:#1d4ed8;border-color:#93c5fd;">One review per product — edit anytime</span>` : ""}
          </div>
          <div class="em-rv-verified-hint ${state.verifiedOrderId ? "is-verified" : "is-standard"}" style="margin-bottom:0.85rem;">
            ${
              state.verifiedOrderId
                ? `✓ Verified Purchase detected for your account — your review will display a Verified Purchase badge.`
                : `You can still share feedback. Only customers with a confirmed order for this product receive the Verified Purchase badge.`
            }
          </div>
          <form class="em-rv-form" data-rv-form>
            <div>
              <label style="display:block;font-size:0.83rem;font-weight:700;margin-bottom:0.3rem;color:#1e293b;">Your Rating</label>
              <div style="display:flex;align-items:center;gap:0.65rem;flex-wrap:wrap;">
                <div class="em-star-picker">${starPickerHtml}</div>
                <span style="font-size:0.84rem;font-weight:700;color:#d97706;">${state.selectedRating}/5 — ${STAR_LABELS[state.selectedRating]}</span>
              </div>
            </div>
            <div>
              <label style="display:block;font-size:0.83rem;font-weight:700;margin-bottom:0.3rem;color:#1e293b;">Review Title (optional)</label>
              <input type="text" class="em-rv-input" data-rv-title maxlength="120" value="${escapeHtml(state.ownReview?.title || "")}" placeholder="Summarize your experience in a few words" />
            </div>
            <div>
              <label style="display:block;font-size:0.83rem;font-weight:700;margin-bottom:0.3rem;color:#1e293b;">Your Review</label>
              <textarea class="em-rv-textarea" data-rv-comment rows="3" maxlength="2000" required placeholder="What did you like or dislike? How is the quality, battery, display, or value?">${escapeHtml(state.ownReview?.comment || "")}</textarea>
            </div>
            <div style="display:flex;gap:0.6rem;flex-wrap:wrap;align-items:center;">
              <button type="submit" class="btn btn-primary" ${state.submitting ? "disabled" : ""}>
                ${state.submitting ? "Saving..." : state.ownReview ? "Update Review" : "Submit Review"}
              </button>
              ${
                state.ownReview
                  ? `<button type="button" class="btn btn-outline" style="color:#dc2626;border-color:#fca5a5;" data-rv-delete>Delete Review</button>`
                  : ""
              }
            </div>
          </form>
        </div>`;

    container.innerHTML = `
      <div class="em-rv-section-head">
        <div>
          <h2 class="section-title" style="margin:0;">Customer Ratings &amp; Reviews</h2>
          <p style="margin:0.2rem 0 0;font-size:0.84rem;color:#64748b;">Real customer feedback for ${escapeHtml(product.name || "this product")}</p>
        </div>
        ${state.starFilter ? `<button type="button" class="em-rv-filter-chip" data-rv-clear-filter>Showing ${state.starFilter}★ only ✕</button>` : ""}
      </div>

      <div class="em-rv-layout">
        <div>
          <div class="em-rv-summary">
            <div class="em-rv-avg-row">
              <div class="em-rv-big-score">${stats.total > 0 ? stats.average.toFixed(1) : "0.0"}</div>
              <div>
                ${renderStarsSvg(stats.average, 18)}
                <div style="font-size:0.82rem;color:#64748b;margin-top:0.2rem;">
                  ${stats.total} ${stats.total === 1 ? "verified rating" : "customer reviews"}
                </div>
              </div>
            </div>
            <div class="em-rv-bars">${barsHtml}</div>
            <p style="margin:0;font-size:0.74rem;color:#64748b;">Click any star row to filter reviews.</p>
          </div>
          ${formHtml}
        </div>

        <div>
          <div class="em-rv-controls">
            <strong style="font-size:0.9rem;color:#0f172a;">${filtered.length} ${filtered.length === 1 ? "Review" : "Reviews"}${state.starFilter ? ` (${state.starFilter}★)` : ""}</strong>
            <select class="sort-select" data-rv-sort aria-label="Sort reviews">
              <option value="newest" ${state.sortBy === "newest" ? "selected" : ""}>Sort: Most Recent</option>
              <option value="helpful" ${state.sortBy === "helpful" ? "selected" : ""}>Sort: Most Helpful</option>
              <option value="highest" ${state.sortBy === "highest" ? "selected" : ""}>Sort: Highest Rating</option>
              <option value="lowest" ${state.sortBy === "lowest" ? "selected" : ""}>Sort: Lowest Rating</option>
            </select>
          </div>
          <div class="em-rv-list">
            ${
              visibleList.length
                ? visibleList.map((r) => buildReviewCardHtml(r, user?.uid || null)).join("")
                : `<div style="padding:2rem 1rem;text-align:center;border:1px dashed #cbd5e1;border-radius:12px;color:#64748b;">
                    <div style="font-size:1.5rem;margin-bottom:0.3rem;">☆</div>
                    <strong style="color:#0f172a;">No reviews yet${state.starFilter ? ` for ${state.starFilter}★` : ""}</strong>
                    <p style="margin:0.25rem 0 0;font-size:0.86rem;">${state.starFilter ? "Try clearing the star filter." : "Be the first customer to share an honest review for this product!"}</p>
                  </div>`
            }
          </div>
          ${
            hiddenMoreCount > 0
              ? `<button type="button" class="btn btn-outline" style="width:100%;margin-top:0.85rem;" data-rv-show-all>View All ${filtered.length} Reviews</button>`
              : ""
          }
        </div>
      </div>
    `;
  }

  // Event delegation scoped to container
  const onClick = async (event) => {
    const pick = event.target.closest("[data-pick-star]");
    if (pick && container.contains(pick)) {
      state.selectedRating = Number(pick.dataset.pickStar);
      const titleDraft = container.querySelector("[data-rv-title]")?.value ?? "";
      const commentDraft = container.querySelector("[data-rv-comment]")?.value ?? "";
      render();
      const titleEl = container.querySelector("[data-rv-title]");
      const commentEl = container.querySelector("[data-rv-comment]");
      if (titleEl) titleEl.value = titleDraft;
      if (commentEl) commentEl.value = commentDraft;
      return;
    }

    const starBtn = event.target.closest("[data-rv-star-filter]");
    if (starBtn && container.contains(starBtn)) {
      const s = Number(starBtn.dataset.rvStarFilter);
      state.starFilter = state.starFilter === s ? 0 : s;
      render();
      return;
    }

    if (event.target.closest("[data-rv-clear-filter]") && container.contains(event.target)) {
      state.starFilter = 0;
      render();
      return;
    }

    if (event.target.closest("[data-rv-show-all]") && container.contains(event.target)) {
      state.showAll = true;
      render();
      return;
    }

    if (event.target.closest("[data-rv-edit]") && container.contains(event.target)) {
      container.querySelector("#emReviewFormCard")?.scrollIntoView({ behavior: "smooth", block: "center" });
      container.querySelector("[data-rv-comment]")?.focus();
      return;
    }

    if (event.target.closest("[data-rv-delete]") && container.contains(event.target)) {
      const user = auth.currentUser;
      if (!user || !state.ownReview) return;
      if (!confirm("Delete your review for this product?")) return;
      try {
        await deleteDoc(doc(db, "reviews", state.ownReview.id));
        state.ownReview = null;
        showToast("Your review was deleted.", "success");
        render();
      } catch {
        showToast("Could not delete review. Please try again.", "error");
      }
      return;
    }

    const helpfulBtn = event.target.closest("[data-rv-helpful]");
    if (helpfulBtn && container.contains(helpfulBtn)) {
      const user = auth.currentUser;
      if (!user) return showToast("Please sign in to mark a review helpful.", "warning");
      const revId = helpfulBtn.dataset.rvHelpful;
      const rev = getReviewsForProduct(product.id).find((r) => r.id === revId);
      if (!rev) return;
      const prevBy = Array.isArray(rev.helpfulBy) ? rev.helpfulBy : [];
      const already = prevBy.includes(user.uid);
      const nextBy = already ? prevBy.filter((id) => id !== user.uid) : [...prevBy, user.uid];
      const nextCount = already ? Math.max(0, Number(rev.helpfulCount || 0) - 1) : Number(rev.helpfulCount || 0) + 1;
      try {
        helpfulBtn.disabled = true;
        await updateDoc(doc(db, "reviews", revId), {
          helpfulBy: nextBy,
          helpfulCount: nextCount
        });
      } catch {
        showToast("Unable to update helpful vote.", "error");
      } finally {
        helpfulBtn.disabled = false;
      }
      return;
    }

    const reportBtn = event.target.closest("[data-rv-report]");
    if (reportBtn && container.contains(reportBtn)) {
      const user = auth.currentUser;
      if (!user) return showToast("Please sign in to report a review.", "warning");
      const revId = reportBtn.dataset.rvReport;
      const rev = getReviewsForProduct(product.id).find((r) => r.id === revId);
      if (!rev) return;
      const prevBy = Array.isArray(rev.reportedBy) ? rev.reportedBy : [];
      if (prevBy.includes(user.uid)) return;
      const reason = prompt("Why are you reporting this review? (e.g., spam, abusive, misleading)");
      if (reason === null) return;
      const cleanReason = reason.trim().slice(0, 300) || "Reported by customer";
      try {
        reportBtn.disabled = true;
        await updateDoc(doc(db, "reviews", revId), {
          reportedBy: [...prevBy, user.uid],
          reportCount: Number(rev.reportCount || 0) + 1,
          flagged: true,
          lastReportReason: cleanReason,
          updatedAt: serverTimestamp()
        });
        showToast("Review reported to moderation team.", "success");
      } catch {
        showToast("Unable to report review.", "error");
        reportBtn.disabled = false;
      }
    }
  };

  const onChange = (event) => {
    const sortEl = event.target.closest("[data-rv-sort]");
    if (sortEl && container.contains(sortEl)) {
      state.sortBy = sortEl.value;
      render();
    }
  };

  const onSubmit = async (event) => {
    const form = event.target.closest("[data-rv-form]");
    if (!form || !container.contains(form)) return;
    event.preventDefault();
    const user = auth.currentUser;
    if (!user) return showToast("Please sign in to submit a review.", "warning");

    const title = (form.querySelector("[data-rv-title]")?.value || "").trim().slice(0, 120);
    const comment = (form.querySelector("[data-rv-comment]")?.value || "").trim().slice(0, 2000);
    const rating = Math.max(1, Math.min(5, Math.round(Number(state.selectedRating || 5))));
    if (!comment) return showToast("Please write a review comment.", "warning");

    state.submitting = true;
    render();
    try {
      const userName = await resolvePublicReviewerName(user);
      const verifiedOrderId = await findVerifiedOrderId(user.uid, product.id);
      const verifiedPurchase = Boolean(verifiedOrderId);
      const reviewId = `${product.id}__${user.uid}`;

      if (state.ownReview) {
        await updateDoc(doc(db, "reviews", state.ownReview.id), {
          rating,
          title,
          comment,
          userName,
          verifiedPurchase,
          verifiedOrderId: verifiedPurchase ? verifiedOrderId : null,
          updatedAt: serverTimestamp()
        });
        state.ownReview = {
          ...state.ownReview,
          rating,
          title,
          comment,
          userName,
          verifiedPurchase,
          verifiedOrderId: verifiedPurchase ? verifiedOrderId : null
        };
        showToast("Review updated!", "success");
      } else {
        const payload = {
          productId: product.id,
          productName: String(product.name || "Product").slice(0, 200),
          userId: user.uid,
          userName,
          rating,
          title,
          comment,
          verifiedPurchase,
          verifiedOrderId: verifiedPurchase ? verifiedOrderId : null,
          hidden: false,
          helpfulCount: 0,
          helpfulBy: [],
          reportCount: 0,
          reportedBy: [],
          flagged: false,
          demo: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        };
        await setDoc(doc(db, "reviews", reviewId), payload);
        state.ownReview = { id: reviewId, ...payload };
        showToast(
          verifiedPurchase ? "Verified review submitted! Thank you." : "Review submitted! Thank you.",
          "success"
        );
      }
      state.verifiedOrderId = verifiedOrderId;
    } catch (err) {
      console.error("Review submit failed:", err);
      showToast("Failed to save review. Please check your connection and try again.", "error");
    } finally {
      state.submitting = false;
      render();
    }
  };

  container.addEventListener("click", onClick);
  container.addEventListener("change", onChange);
  container.addEventListener("submit", onSubmit);

  const unsubscribeCache = subscribeToReviews(render);
  const unsubscribeAuth = auth.onAuthStateChanged(() => {
    refreshOwnState();
  });

  render();
  refreshOwnState();

  return () => {
    container.removeEventListener("click", onClick);
    container.removeEventListener("change", onChange);
    container.removeEventListener("submit", onSubmit);
    unsubscribeCache();
    unsubscribeAuth();
  };
}

function closeReviewsModal() {
  if (!modalState) return;
  modalState.unmount?.();
  modalState.overlay.remove();
  document.body.style.overflow = modalState.prevOverflow;
  modalState = null;
}

function renderModalReviewsBody() {
  // Handled automatically via mountReviewsController subscriber
}

export function openReviewsModal(product, focusForm = false) {
  if (!product) return;
  closeReviewsModal();

  const price = Number(product.price || 0);
  const discountPrice = Number(product.discountPrice || 0);
  const hasDiscount = discountPrice > 0 && discountPrice < price;
  const finalPrice = hasDiscount ? discountPrice : price;
  const discountPct = hasDiscount ? Math.round(((price - discountPrice) / price) * 100) : 0;
  const stock = Number(product.stock ?? 0);
  const warranty = extractWarranty(product);
  const features = extractKeyFeatures(product, 5);
  const imgUrl = (Array.isArray(product.images) && product.images[0]) || product.image || "";

  const overlay = document.createElement("div");
  overlay.className = "em-rv-modal-overlay";
  overlay.innerHTML = `
    <div class="em-rv-modal" role="dialog" aria-modal="true" aria-label="Product details and reviews for ${escapeHtml(product.name)}">
      <button type="button" class="em-rv-modal-close" data-em-modal-close aria-label="Close reviews modal">×</button>
      <div class="em-rv-modal-product">
        ${imgUrl ? `<img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(product.name)}" />` : `<div></div>`}
        <div>
          <div style="display:flex;align-items:center;gap:0.45rem;flex-wrap:wrap;margin-bottom:0.25rem;font-size:0.78rem;color:#64748b;font-weight:700;">
            <span>${escapeHtml(product.brand || product.category || "Electronics")}</span>
            ${franchiseBadgeHtml(product)}
          </div>
          <h2 style="margin:0 0 0.4rem;font-size:1.25rem;color:#0f172a;">${escapeHtml(product.name)}</h2>
          <div style="display:flex;align-items:baseline;gap:0.55rem;flex-wrap:wrap;margin-bottom:0.45rem;">
            <strong style="font-size:1.25rem;color:#0f172a;">₹${finalPrice.toLocaleString("en-IN")}</strong>
            ${hasDiscount ? `<del style="color:#94a3b8;font-size:0.9rem;">₹${price.toLocaleString("en-IN")}</del><span style="color:#16a34a;font-size:0.84rem;font-weight:800;">${discountPct}% off</span>` : ""}
            <span class="em-meta-chip ${stock <= 0 ? "is-outstock" : stock <= 5 ? "is-lowstock" : "is-instock"}">${stock <= 0 ? "Out of Stock" : `In Stock (${stock})`}</span>
            ${warranty ? `<span class="em-meta-chip is-warranty">Warranty: ${escapeHtml(warranty)}</span>` : ""}
          </div>
          ${product.description ? `<p style="margin:0 0 0.45rem;font-size:0.86rem;color:#475569;line-height:1.45;">${escapeHtml(product.description)}</p>` : ""}
          ${features.length ? `<ul class="em-feature-list" style="margin-bottom:0.55rem;">${features.map((f) => `<li>${escapeHtml(f)}</li>`).join("")}</ul>` : ""}
          <a href="product-details.html?id=${encodeURIComponent(product.id)}" class="btn btn-outline" style="padding:0.35rem 0.75rem;font-size:0.8rem;">Open Full Product Page →</a>
        </div>
      </div>
      <div data-em-modal-reviews></div>
    </div>
  `;

  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  document.body.appendChild(overlay);

  const reviewsMount = overlay.querySelector("[data-em-modal-reviews]");
  const unmount = mountReviewsController(reviewsMount, product, { showAllDefault: true });

  modalState = { overlay, unmount, prevOverflow };

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay || e.target.closest("[data-em-modal-close]")) closeReviewsModal();
  });

  if (focusForm) {
    setTimeout(() => {
      overlay.querySelector("#emReviewFormCard")?.scrollIntoView({ behavior: "smooth", block: "center" });
      overlay.querySelector("[data-rv-comment]")?.focus();
    }, 80);
  }
}

let modalListenersBound = false;
export function initProductReviewsModal(productLookup) {
  startGlobalReviewsListener();
  if (modalListenersBound) return;
  modalListenersBound = true;

  document.addEventListener("click", (event) => {
    const openBtn = event.target.closest("[data-open-reviews]");
    if (openBtn) {
      event.preventDefault();
      const product = productLookup(openBtn.dataset.openReviews);
      if (product) openReviewsModal(product, false);
      return;
    }
    const writeBtn = event.target.closest("[data-write-review]");
    if (writeBtn) {
      event.preventDefault();
      const product = productLookup(writeBtn.dataset.writeReview);
      if (product) openReviewsModal(product, true);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modalState) {
      event.preventDefault();
      closeReviewsModal();
    }
  });
}
