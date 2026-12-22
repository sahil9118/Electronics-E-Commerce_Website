import { auth, db } from "./firebase-config.js";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  getIdTokenResult
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

async function checkIsAuthorizedRider(user) {
  const tokenResult = await getIdTokenResult(user, true);
  if (tokenResult.claims.delivery === true || tokenResult.claims.admin === true) {
    return true;
  }

  try {
    const dpSnap = await getDoc(doc(db, "deliveryPartners", user.uid));
    return dpSnap.exists() && dpSnap.data().active !== false;
  } catch {
    return false;
  }
}

/**
 * Sign in as Delivery Partner (Custom Claim OR active Admin-created deliveryPartners doc).
 */
export async function deliveryLogin(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const allowed = await checkIsAuthorizedRider(cred.user);

  if (!allowed) {
    await signOut(auth);
    const err = new Error("Access denied. Delivery partner only or account inactive.");
    err.code = "auth/not-delivery";
    throw err;
  }

  return cred.user;
}

export async function deliveryLogout() {
  await signOut(auth);
  window.location.href = "/delivery/login.html";
}

/**
 * Guard for Delivery Portal pages. Hides UI until verified.
 */
export function requireDelivery(onReady) {
  document.documentElement.style.visibility = "hidden";

  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.href = "/delivery/login.html";
      return;
    }

    try {
      const allowed = await checkIsAuthorizedRider(user);
      if (!allowed) {
        await signOut(auth);
        window.location.href = "/delivery/login.html";
        return;
      }

      document.documentElement.style.visibility = "visible";
      if (onReady) onReady(user);
    } catch {
      await signOut(auth);
      window.location.href = "/delivery/login.html";
    }
  });
}
