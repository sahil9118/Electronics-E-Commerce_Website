import { auth, db } from "./firebase-config.js";
import { getIdTokenResult, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { collection, getDocs, doc, getDoc, query, where, onSnapshot, updateDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

export function showToast(message, type = "info") {
  let container = document.getElementById("toastContainer");
  if (!container) {
    container = document.createElement("div");
    container.id = "toastContainer";
    container.className = "toast-container";
    document.body.appendChild(container);
  }
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

function renderNavbar() {
  const header = document.getElementById("siteHeader");
  if (!header) return;

  header.className = "navbar";
  header.innerHTML = `
    <div class="container">
      <div class="navbar-top">
        <button class="mobile-menu-btn" id="mobileMenuBtn" type="button" aria-label="Open menu" aria-controls="navbarBottom" aria-expanded="false">&#9776;</button>
        <a href="index.html" class="brand-logo">Electro<span>Mart</span></a>

        <div class="search-wrapper">
          <form class="search-form" id="navSearchForm">
            <input type="text" id="navSearchInput" placeholder="Search laptops, smartphones, headphones..." autocomplete="off" />
            <button type="submit">Search</button>
          </form>
          <div class="search-suggestions" id="searchSuggestions"></div>
        </div>

        <div class="nav-actions">
          <div class="account-menu" id="notifMenu">
            <button class="nav-icon-link" id="notifMenuBtn" type="button" title="Notifications" aria-label="Notifications" style="background:none;border:none;cursor:pointer;">
              <span class="nav-icon-wrap">&#128276;<span class="badge-count" id="notifBadge" style="display:none;">0</span></span>
            </button>
            <div class="account-dropdown" id="notifDropdown" style="width:300px;max-height:360px;overflow-y:auto;">
              <div style="padding:0.75rem 1rem;font-weight:700;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;">
                <span>Notifications</span>
                <button type="button" id="markAllReadBtn" style="width:auto;padding:0;border:none;color:var(--primary);font-size:0.78rem;font-weight:600;cursor:pointer;">Mark read</button>
              </div>
              <div id="notifList" style="padding:0.65rem 1rem;font-size:0.85rem;color:var(--text-muted);">No notifications yet.</div>
            </div>
          </div>
          <a href="cart.html" class="nav-icon-link" title="Cart" aria-label="Shopping Cart">
            <span class="nav-icon-wrap">&#128722;<span class="badge-count" id="cartBadge">0</span></span>
            <span class="nav-label">Cart</span>
          </a>
          <div class="account-menu" id="accountMenu">
            <button class="nav-icon-link" id="accountMenuBtn" type="button" aria-label="Account menu" style="background:none;border:none;cursor:pointer;">
              <span class="nav-icon-wrap">&#128100;</span>
              <span class="nav-label" id="navUserLabel">Account</span> &#9662;
            </button>
            <div class="account-dropdown" id="accountDropdown">
              <a href="login.html">Login</a>
              <a href="register.html">Register</a>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="navbar-bottom" id="navbarBottom">
      <div class="container">
        <nav class="nav-links">
          <a href="index.html">Home</a>
          <a href="products.html?category=Smartphones">Smartphones</a>
          <a href="products.html?category=Laptops">Laptops</a>
          <a href="products.html?category=Headphones">Headphones</a>
          <a href="products.html?category=Smart%20Watches">Smart Watches</a>
          <a href="products.html?category=Televisions">Televisions</a>
          <a href="about.html">About Us</a>
          <a href="contact.html">Contact</a>
        </nav>
      </div>
    </div>
  `;

  const syncHeaderHeight = () => {
    document.body.style.setProperty("--site-header-height", `${Math.ceil(header.getBoundingClientRect().height)}px`);
  };
  syncHeaderHeight();
  if ("ResizeObserver" in window) new ResizeObserver(syncHeaderHeight).observe(header);
  else window.addEventListener("resize", syncHeaderHeight);

  const currentPage = window.location.pathname.split("/").pop() || "index.html";
  const currentCategory = new URLSearchParams(window.location.search).get("category");
  header.querySelectorAll(".nav-links a").forEach((link) => {
    const target = new URL(link.href);
    const targetPage = target.pathname.split("/").pop() || "index.html";
    const targetCategory = target.searchParams.get("category");
    const isCurrent =
      targetPage === "index.html"
        ? currentPage === "index.html" || currentPage === ""
        : targetPage === currentPage && targetCategory === currentCategory;
    if (isCurrent) {
      link.classList.add("active");
      link.setAttribute("aria-current", "page");
    }
  });

  // Mobile menu toggle
  const mobileBtn = document.getElementById("mobileMenuBtn");
  const navBottom = document.getElementById("navbarBottom");
  const closeMobileMenu = () => {
    navBottom?.classList.remove("open");
    mobileBtn?.setAttribute("aria-expanded", "false");
    mobileBtn?.setAttribute("aria-label", "Open menu");
    if (mobileBtn) mobileBtn.textContent = "☰";
  };
  mobileBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    const isOpen = navBottom.classList.toggle("open");
    mobileBtn.setAttribute("aria-expanded", String(isOpen));
    mobileBtn.setAttribute("aria-label", isOpen ? "Close menu" : "Open menu");
    mobileBtn.textContent = isOpen ? "×" : "☰";
    accountMenu?.classList.remove("open");
    notifMenu?.classList.remove("open");
  });
  navBottom?.querySelectorAll("a").forEach((link) => link.addEventListener("click", closeMobileMenu));

  // Account & Notification dropdown toggles
  const accountMenu = document.getElementById("accountMenu");
  const accountBtn = document.getElementById("accountMenuBtn");
  const notifMenu = document.getElementById("notifMenu");
  const notifBtn = document.getElementById("notifMenuBtn");

  accountBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeMobileMenu();
    notifMenu?.classList.remove("open");
    accountMenu.classList.toggle("open");
  });
  notifBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    closeMobileMenu();
    accountMenu?.classList.remove("open");
    notifMenu.classList.toggle("open");
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest("#navbarBottom, #mobileMenuBtn")) closeMobileMenu();
    accountMenu?.classList.remove("open");
    notifMenu?.classList.remove("open");
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      closeMobileMenu();
      accountMenu?.classList.remove("open");
      notifMenu?.classList.remove("open");
    }
  });
  window.addEventListener("resize", () => {
    if (window.innerWidth > 768) closeMobileMenu();
  });

  // Search form submit
  const searchForm = document.getElementById("navSearchForm");
  const searchInput = document.getElementById("navSearchInput");
  const syncSearchPlaceholder = () => {
    if (searchInput) searchInput.placeholder = window.innerWidth <= 768
      ? "Search products..."
      : "Search laptops, smartphones, headphones...";
  };
  syncSearchPlaceholder();
  window.addEventListener("resize", syncSearchPlaceholder);
  searchForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = searchInput.value.trim();
    if (q) window.location.href = `products.html?search=${encodeURIComponent(q)}`;
  });

  // Live search suggestions
  let cachedProducts = null;
  const suggestionsBox = document.getElementById("searchSuggestions");
  searchInput?.addEventListener("input", async () => {
    const query = searchInput.value.trim().toLowerCase();
    if (query.length < 2) {
      suggestionsBox.classList.remove("active");
      return;
    }
    try {
      if (!cachedProducts) {
        try {
          const snap = await getDocs(collection(db, "products"));
          cachedProducts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        } catch {
          cachedProducts = [];
        }
      }
      const matches = cachedProducts
        .filter((p) => p.active !== false && p.name?.toLowerCase().includes(query))
        .slice(0, 6);

      if (matches.length === 0) {
        suggestionsBox.classList.remove("active");
        return;
      }

      suggestionsBox.innerHTML = matches
        .map(
          (p) => `
        <div class="suggestion-item" onclick="window.location.href='product-details.html?id=${p.id}'">
          <img src="${p.images?.[0] || "assets/images/placeholder.png"}" alt="${p.name}" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;">${p.name}</div>
            <div style="font-size:0.8rem;color:var(--secondary);">₹${(p.discountPrice || p.price || 0).toLocaleString("en-IN")}</div>
          </div>
        </div>`
        )
        .join("");
      suggestionsBox.classList.add("active");
    } catch {
      suggestionsBox.classList.remove("active");
    }
  });
}

function renderFooter() {
  const footer = document.getElementById("siteFooter");
  if (!footer) return;

  footer.className = "footer";
  footer.innerHTML = `
    <div class="container">
      <div class="footer-grid">
        <div>
          <h4>ElectroMart</h4>
          <p style="font-size:0.9rem;line-height:1.7;">Your trusted destination for genuine electronics, laptops, smartphones, and smart gadgets with fast delivery.</p>
          <div class="footer-social" aria-label="Social links">
            <a href="contact.html" aria-label="Email support" title="Email support">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/></svg>
            </a>
            <a href="about.html" aria-label="About Electro Mart" title="About Electro Mart">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/></svg>
            </a>
            <a href="track-order.html" aria-label="Track order" title="Track order">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>
            </a>
          </div>
          <form class="footer-newsletter" id="footerNewsletterForm" aria-label="Deal alerts signup">
            <input type="email" id="footerNewsletterEmail" required placeholder="Your email for deal alerts" />
            <button type="submit">Notify</button>
          </form>
        </div>
        <div>
          <h4>Shop</h4>
          <ul>
            <li><a href="products.html?category=Smartphones">Smartphones</a></li>
            <li><a href="products.html?category=Laptops">Laptops</a></li>
            <li><a href="products.html?category=Headphones">Headphones</a></li>
          </ul>
        </div>
        <div>
          <h4>Customer Service</h4>
          <ul>
            <li><a href="my-orders.html">My Orders</a></li>
            <li><a href="track-order.html">Track Order</a></li>
            <li><a href="about.html">About Us</a></li>
            <li><a href="contact.html">Contact Us</a></li>
          </ul>
        </div>
        <div>
          <h4>Account</h4>
          <ul>
            <li><a href="profile.html">My Profile</a></li>
            <li><a href="cart.html">Shopping Cart</a></li>
            <li><a href="admin/login.html">Admin Panel</a></li>
            <li><a href="delivery/login.html">Delivery Portal</a></li>
            <li><a href="franchise/login.html">Franchise Portal</a></li>
            <li><a href="super-admin/login.html">Super Admin</a></li>
          </ul>
        </div>
      </div>
      <div class="footer-bottom">
        &copy; ${new Date().getFullYear()} ElectroMart. All rights reserved.
      </div>
    </div>
  `;

  document.getElementById("footerNewsletterForm")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = document.getElementById("footerNewsletterEmail");
    const email = input?.value.trim() || "";
    if (!email) return;
    try {
      localStorage.setItem("em_newsletter_email", email);
    } catch {
      // Ignore storage errors
    }
    showToast(`Saved ${email} for deal alerts on this device!`, "success");
    event.currentTarget.reset();
  });
}

export function updateNavbarUserDisplay(fullName, email) {
  const label = document.getElementById("navUserLabel");
  const button = document.getElementById("accountMenuBtn");
  const nameEl = document.getElementById("dropdownUserName");
  const emailEl = document.getElementById("dropdownUserEmail");
  if (label && fullName) {
    label.textContent = fullName.trim();
    label.title = fullName;
  }
  if (button && fullName) button.setAttribute("aria-label", `Account menu for ${fullName.trim()}`);
  if (nameEl && fullName) nameEl.textContent = fullName;
  if (emailEl && email) emailEl.textContent = email;
}

function initAuthNavbar() {
  let authChangeId = 0;
  let unsubscribeNotifications = null;
  let unsubscribeProfile = null;
  onAuthStateChanged(auth, async (user) => {
    const changeId = ++authChangeId;
    unsubscribeNotifications?.();
    unsubscribeProfile?.();
    unsubscribeNotifications = null;
    unsubscribeProfile = null;
    const dropdown = document.getElementById("accountDropdown");
    const label = document.getElementById("navUserLabel");
    if (!dropdown || !label) return;

    if (user) {
      // Older builds stored admin and delivery sessions in the storefront app.
      // Clear those sessions once so a panel login never appears as a customer.
      try {
        const token = await getIdTokenResult(user);
        if (changeId !== authChangeId) return;
        if (token.claims.admin === true || token.claims.delivery === true) {
          await signOut(auth);
          return;
        }
      } catch {
        if (changeId !== authChangeId) return;
        label.textContent = "Account";
        label.title = "Account";
        return;
      }
      const authName = user.displayName?.trim() || user.email?.split("@")[0] || "Account";
      updateNavbarUserDisplay(authName, user.email || "");
      dropdown.innerHTML = `
        <div style="padding:0.75rem 1rem;background:#F8FAFC;border-bottom:1px solid var(--border);">
          <div id="dropdownUserName" style="font-weight:700;font-size:0.92rem;color:var(--primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
          <div id="dropdownUserEmail" style="font-size:0.78rem;color:var(--text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></div>
        </div>
        <a href="profile.html">My Profile</a>
        <a href="my-orders.html">My Orders</a>
        <a href="cart.html">My Cart</a>
        <button id="navLogoutBtn" type="button" style="color:var(--danger);font-weight:600;">Logout</button>
      `;
      updateNavbarUserDisplay(authName, user.email || "");
      try {
        unsubscribeProfile = onSnapshot(doc(db, "users", user.uid), (userSnap) => {
          if (changeId !== authChangeId || !userSnap.exists()) return;
          const profile = userSnap.data();
          const emailMatches =
            !profile.email ||
            !user.email ||
            profile.email.trim().toLowerCase() === user.email.trim().toLowerCase();
          const displayName = emailMatches
            ? profile.fullName?.trim() || profile.name?.trim() || authName
            : authName;
          updateNavbarUserDisplay(displayName, user.email || profile.email || "");
        });
      } catch {
        // Keep the Firebase Auth name when the profile is unavailable.
      }
      document.getElementById("navLogoutBtn")?.addEventListener("click", async () => {
        await signOut(auth);
        showToast("Logged out successfully", "success");
        window.location.href = "index.html";
      });

      // Update cart badge
      try {
        const cartSnap = await getDoc(doc(db, "carts", user.uid));
        const cartItems = cartSnap.exists() ? cartSnap.data().items || [] : [];
        const cartCount = cartItems.reduce((sum, item) => sum + (item.quantity || 1), 0);
        const cartBadge = document.getElementById("cartBadge");
        if (cartBadge) cartBadge.textContent = cartCount;
      } catch {
        // Ignore badge fetch errors on unconfigured Firebase
      }

      // Live Order Notifications listener
      try {
        const notifQuery = query(collection(db, "notifications"), where("userId", "==", user.uid));
        unsubscribeNotifications = onSnapshot(notifQuery, (snap) => {
          if (changeId !== authChangeId) return;
          const list = snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
          const unread = list.filter((n) => !n.read);

          const badge = document.getElementById("notifBadge");
          if (badge) {
            badge.textContent = unread.length;
            badge.style.display = unread.length > 0 ? "flex" : "none";
          }

          const listEl = document.getElementById("notifList");
          if (listEl) {
            if (list.length === 0) {
              listEl.innerHTML = `<div style="padding:0.5rem 0;color:var(--text-muted);">No notifications yet.</div>`;
            } else {
              listEl.innerHTML = list
                .slice(0, 8)
                .map(
                  (n) => `
                <a href="track-order.html?id=${n.orderId || ""}" style="padding:0.65rem 0.25rem;display:block;border-bottom:1px solid var(--border);background:${n.read ? "transparent" : "#EFF6FF"};">
                  <div style="font-weight:700;font-size:0.84rem;color:var(--text);">${n.title || "Order Update"}</div>
                  <div style="font-size:0.78rem;color:var(--text-muted);">${n.message || ""}</div>
                </a>`
                )
                .join("");
            }
          }

          document.getElementById("markAllReadBtn")?.addEventListener("click", async (e) => {
            e.stopPropagation();
            for (const n of unread) {
              await updateDoc(doc(db, "notifications", n.id), { read: true }).catch(() => {});
            }
          });
        });
      } catch {
        // Ignore notification errors
      }
    } else {
      label.textContent = "Account";
      label.title = "Account";
      document.getElementById("accountMenuBtn")?.setAttribute("aria-label", "Account menu");
      dropdown.innerHTML = `
        <a href="login.html">Login</a>
        <a href="register.html">Register</a>
      `;
      const cartBadge = document.getElementById("cartBadge");
      const notifBadge = document.getElementById("notifBadge");
      if (cartBadge) cartBadge.textContent = "0";
      if (notifBadge) {
        notifBadge.textContent = "0";
        notifBadge.style.display = "none";
      }
    }
  });
}

document.addEventListener("DOMContentLoaded", () => {
  renderNavbar();
  renderFooter();
  initAuthNavbar();
});
