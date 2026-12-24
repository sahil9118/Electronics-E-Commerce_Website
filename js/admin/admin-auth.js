import { auth } from "../firebase-config.js";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  getIdTokenResult,
  setPersistence,
  browserSessionPersistence
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

/**
 * Sign in and verify an Admin or Super Admin custom claim.
 * Uses session-only persistence so closing the tab/browser requires re-login.
 */
export async function adminLogin(email, password) {
  await setPersistence(auth, browserSessionPersistence);
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const tokenResult = await getIdTokenResult(cred.user, true);

  if (tokenResult.claims.admin !== true && tokenResult.claims.role !== "super_admin") {
    await signOut(auth);
    const err = new Error("Admin or Super Admin access required.");
    err.code = "auth/not-admin";
    throw err;
  }

  return cred.user;
}

/**
 * Sign out admin and redirect to admin login.
 */
export async function adminLogout() {
  document.documentElement.style.visibility = "hidden";
  sessionStorage.clear();
  await signOut(auth);
  window.location.replace("/admin/login.html");
}

/**
 * Render shared admin sidebar navigation.
 */
export function renderAdminSidebar(active) {
  const sidebar = document.getElementById("adminSidebar");
  if (!sidebar) return;

  const groups = [
    {
      title: "Overview",
      links: [
        { id: "dashboard", label: "Dashboard", href: "dashboard.html", icon: "📊" },
        { id: "reports", label: "Sales Reports", href: "reports.html", icon: "📈" }
      ]
    },
    {
      title: "Catalog",
      links: [
        { id: "products", label: "Products", href: "products.html", icon: "📦" },
        { id: "add-product", label: "Add Product", href: "add-product.html", icon: "➕" },
        { id: "categories", label: "Categories", href: "categories.html", icon: "🗂️" },
        { id: "inventory", label: "Inventory & Alerts", href: "inventory.html", icon: "⚠️" }
      ]
    },
    {
      title: "Sales & Delivery",
      links: [
        { id: "orders", label: "Orders", href: "orders.html", icon: "🛒" },
        { id: "delivery-partners", label: "Delivery Partners", href: "delivery-partners.html", icon: "🛵" },
        { id: "customers", label: "Customers", href: "customers.html", icon: "👥" },
        { id: "coupons", label: "Coupons", href: "coupons.html", icon: "🏷️" },
        { id: "reviews", label: "Reviews", href: "reviews.html", icon: "⭐" }
      ]
    },
    {
      title: "System",
      links: [
        { id: "settings", label: "Settings", href: "settings.html", icon: "⚙️" }
      ]
    }
  ];

  sidebar.innerHTML = `
    <div class="admin-brand">
      <div>Electro<span>Admin</span></div>
      <button type="button" id="adminSidebarCloseBtn" class="admin-sidebar-close" aria-label="Close sidebar">&times;</button>
    </div>
    ${groups
      .map(
        (g) => `
      <div class="admin-nav-group">${g.title}</div>
      ${g.links
        .map(
          (l) =>
            `<a href="${l.href}" class="admin-nav-link ${active === l.id ? "active" : ""}"><span>${l.icon}</span>${l.label}</a>`
        )
        .join("")}`
      )
      .join("")}
    <div class="admin-sidebar-footer">
      <a href="../index.html" class="admin-nav-link"><span>🌐</span>View Storefront</a>
      <button id="adminLogoutBtn" type="button" class="admin-nav-link" style="background:none;border:none;text-align:left;cursor:pointer;color:#FCA5A5;"><span>🚪</span>Logout</button>
    </div>
  `;

  // Ensure backdrop exists for mobile/tablet slide-over sidebar
  const layout = sidebar.closest(".admin-layout");
  let backdrop = document.getElementById("adminSidebarBackdrop");
  if (layout && !backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "adminSidebarBackdrop";
    backdrop.className = "admin-sidebar-backdrop";
    layout.appendChild(backdrop);
  }

  const closeDrawer = () => {
    layout?.classList.remove("sidebar-open");
    backdrop?.classList.remove("show");
  };

  document.getElementById("adminSidebarCloseBtn")?.addEventListener("click", closeDrawer);
  backdrop?.addEventListener("click", closeDrawer);
  sidebar.querySelectorAll(".admin-nav-link").forEach((link) => {
    link.addEventListener("click", () => {
      if (window.innerWidth <= 900) closeDrawer();
    });
  });

  // Add compact mobile header bar on pages that do not provide #toggleSidebarBtn
  const mainEl = layout?.querySelector(".admin-main");
  if (mainEl && !document.getElementById("toggleSidebarBtn") && !document.getElementById("adminMobileBar")) {
    const mobileBar = document.createElement("div");
    mobileBar.id = "adminMobileBar";
    mobileBar.className = "admin-mobile-bar";
    mobileBar.innerHTML = `
      <span style="font-weight:800;font-style:italic;font-size:1.1rem;">Electro<span style="color:var(--yellow,#FFE500);">Admin</span></span>
      <button type="button" class="admin-mobile-toggle" id="adminMobileToggleBtn" aria-label="Open menu">&#9776;</button>
    `;
    mainEl.insertBefore(mobileBar, mainEl.firstChild);
    document.getElementById("adminMobileToggleBtn")?.addEventListener("click", () => {
      const isOpen = layout.classList.toggle("sidebar-open");
      backdrop?.classList.toggle("show", isOpen);
    });
  }

  document.getElementById("adminLogoutBtn")?.addEventListener("click", adminLogout);
}

/**
 * Auth guard for all admin pages. Hides UI until an Admin claim is verified.
 */
export function requireAdmin(onReady) {
  document.documentElement.style.visibility = "hidden";
  let ready = false;

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.replace("/admin/login.html");
      return;
    }

    try {
      const tokenResult = await getIdTokenResult(user, true);
      if (tokenResult.claims.admin !== true && tokenResult.claims.role !== "super_admin") {
        window.location.replace("/admin/login.html?denied=1");
        return;
      }

      if (auth.currentUser !== user) return;
      document.documentElement.style.removeProperty("visibility");
      if (!ready && onReady) onReady(user);
      ready = true;
    } catch {
      window.location.replace("/admin/login.html?denied=1");
    }
  });
}
