import { auth, db } from "./firebase-config.js";
import { showToast, updateNavbarUserDisplay } from "./navbar.js?v=20261231-align1";
import { onAuthStateChanged, updateProfile, deleteUser } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc,
  getDoc,
  setDoc,
  collection,
  query,
  where,
  getDocs,
  addDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

let currentUser = null;

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

async function loadAddresses() {
  const list = document.getElementById("savedAddressesList");
  if (!list || !currentUser) return;

  const q = query(collection(db, "addresses"), where("userId", "==", currentUser.uid));
  let snap;
  try {
    snap = await getDocs(q);
  } catch {
    list.innerHTML = `<p style="color:var(--danger);">Could not load addresses. Please try again.</p>`;
    return;
  }

  if (snap.empty) {
    list.innerHTML = `<p style="color:var(--text-muted);">No saved addresses yet.</p>`;
    return;
  }

  list.classList.add("profile-address-list");
  list.innerHTML = snap.docs
    .map((d) => {
      const a = d.data();
      return `
      <div class="profile-address-item">
        <div>
          <div style="font-weight:700;">${escapeHtml(a.fullName)} &bull; ${escapeHtml(a.mobile)}</div>
          <div style="font-size:0.9rem;color:var(--text-muted);">${escapeHtml(a.street)}, ${escapeHtml(a.city)}, ${escapeHtml(a.state)} - ${escapeHtml(a.pincode)}</div>
        </div>
        <button type="button" onclick="window.deleteAddress('${d.id}')" style="background:none;border:none;color:var(--danger);cursor:pointer;font-weight:600;">Delete</button>
      </div>`;
    })
    .join("");
}

window.deleteAddress = async (id) => {
  try {
    await deleteDoc(doc(db, "addresses", id));
    showToast("Address deleted.", "info");
    await loadAddresses();
  } catch {
    showToast("Could not delete this address. Please try again.", "error");
  }
};

document.getElementById("profileUpdateForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;

  const fullName = document.getElementById("profName").value.trim();
  const mobile = document.getElementById("profMobile").value.trim();
  const btn = document.getElementById("updateProfileBtn");

  if (fullName.length < 2) {
    return showToast("Please enter a valid full name.", "error");
  }
  if (mobile && !/^\d{10}$/.test(mobile)) {
    return showToast("Please enter a valid 10-digit mobile number.", "error");
  }

  btn.disabled = true;
  btn.textContent = "Updating...";

  try {
    await updateProfile(currentUser, { displayName: fullName });

    const userRef = doc(db, "users", currentUser.uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      await setDoc(userRef, { fullName, mobile, updatedAt: serverTimestamp() }, { merge: true });
    } else {
      await setDoc(userRef, {
        uid: currentUser.uid,
        fullName,
        email: currentUser.email || "",
        mobile,
        role: "customer",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    }

    updateNavbarUserDisplay(fullName, currentUser.email || "");
    showToast("Profile updated successfully!", "success");
  } catch (err) {
    showToast(err.message || "Failed to update profile.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Update Profile";
  }
});

document.getElementById("deleteAccountBtn")?.addEventListener("click", async () => {
  if (!currentUser) return;
  const confirmed = confirm(
    "Are you sure you want to permanently delete your account? This cannot be undone."
  );
  if (!confirmed) return;

  const btn = document.getElementById("deleteAccountBtn");
  btn.disabled = true;
  btn.textContent = "Deleting...";

  try {
    const uid = currentUser.uid;
    // Remove user profile and cart docs (ignore if missing)
    await Promise.allSettled([
      deleteDoc(doc(db, "users", uid)),
      deleteDoc(doc(db, "carts", uid))
    ]);

    await deleteUser(currentUser);
    showToast("Your account has been deleted.", "info");
    setTimeout(() => (window.location.href = "index.html"), 900);
  } catch (err) {
    if (err.code === "auth/requires-recent-login") {
      showToast("For security, please log out and log back in before deleting your account.", "warning");
    } else {
      showToast(err.message || "Failed to delete account.", "error");
    }
    btn.disabled = false;
    btn.textContent = "Delete My Account";
  }
});

document.getElementById("addressForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;

  const data = {
    userId: currentUser.uid,
    fullName: document.getElementById("addrName").value.trim(),
    mobile: document.getElementById("addrMobile").value.trim(),
    street: document.getElementById("addrStreet").value.trim(),
    city: document.getElementById("addrCity").value.trim(),
    state: document.getElementById("addrState").value.trim(),
    pincode: document.getElementById("addrPincode").value.trim(),
    createdAt: serverTimestamp()
  };
  if (data.fullName.length < 2 || !/^\d{10}$/.test(data.mobile) ||
      !data.street || !data.city || !data.state || !/^\d{6}$/.test(data.pincode)) {
    showToast("Enter a name, 10-digit mobile number, complete address, and 6-digit PIN code.", "error");
    return;
  }

  const btn = document.getElementById("saveAddressBtn");
  btn.disabled = true;
  btn.textContent = "Saving...";
  try {
    await addDoc(collection(db, "addresses"), data);
    showToast("Address saved!", "success");
    e.target.reset();
    await loadAddresses();
  } catch {
    showToast("Could not save address. Please try again.", "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Save Address";
  }
});

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    currentUser = null;
    window.location.href = "login.html";
    return;
  }
  currentUser = user;

  const nameInput = document.getElementById("profName");
  const emailInput = document.getElementById("profEmail");
  const mobileInput = document.getElementById("profMobile");
  const list = document.getElementById("savedAddressesList");

  // Clear previous state immediately so another user's details never flash
  if (nameInput) nameInput.value = "";
  if (emailInput) emailInput.value = "";
  if (mobileInput) mobileInput.value = "";
  if (list) list.innerHTML = `<p style="color:var(--text-muted);">Loading your addresses...</p>`;

  let fullName = user.displayName || (user.email ? user.email.split("@")[0] : "");
  let email = user.email || "";
  let mobile = "";

  try {
    const userSnap = await getDoc(doc(db, "users", user.uid));
    if (userSnap.exists()) {
      const u = userSnap.data();
      if (u.fullName) fullName = u.fullName;
      if (u.email) email = u.email;
      if (u.mobile) mobile = u.mobile;
    }
  } catch {
    // Fallback to Firebase Auth profile
  }

  if (nameInput) nameInput.value = fullName;
  if (emailInput) emailInput.value = email;
  if (mobileInput) mobileInput.value = mobile;

  loadAddresses();
});
