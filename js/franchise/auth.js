import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  getIdTokenResult
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBvP8aSRgYKXp6w1Jr3PCpTAbuxS1ZK9UM",
  authDomain: "electronics-ecommerce-c05da.firebaseapp.com",
  projectId: "electronics-ecommerce-c05da",
  storageBucket: "electronics-ecommerce-c05da.firebasestorage.app",
  messagingSenderId: "208548973634",
  appId: "1:208548973634:web:8cc750b26b501ac2c3f1db"
};

const app = initializeApp(firebaseConfig, "ElectroMartFranchise");
export const auth = getAuth(app);
export const db = getFirestore(app);

async function getFranchiseRecord(user) {
  const snap = await getDoc(doc(db, "franchises", user.uid));
  if (!snap.exists()) return null;
  const data = snap.data();
  if (data.status !== "active") return null;
  return { id: snap.id, ...data };
}

export async function franchiseLogin(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  const record = await getFranchiseRecord(cred.user);
  if (!record) {
    const token = await getIdTokenResult(cred.user, true);
    if (token.claims.role !== "franchise") {
      await signOut(auth);
      throw new Error("Access denied. Active franchise account required.");
    }
    return { user: cred.user, franchise: { id: cred.user.uid, franchiseName: "Franchise", commissionPercent: 10 } };
  }
  return { user: cred.user, franchise: record };
}

export async function franchiseLogout() {
  await signOut(auth);
  window.location.href = "/franchise/login.html";
}

export function requireFranchise(onReady) {
  document.documentElement.style.visibility = "hidden";
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.href = "/franchise/login.html";
      return;
    }
    try {
      const record = await getFranchiseRecord(user);
      if (!record) {
        const token = await getIdTokenResult(user, true);
        if (token.claims.role !== "franchise") {
          await signOut(auth);
          window.location.href = "/franchise/login.html";
          return;
        }
        document.documentElement.style.visibility = "visible";
        if (onReady) onReady(user, { id: user.uid, franchiseName: "Franchise", commissionPercent: 10 });
        return;
      }
      document.documentElement.style.visibility = "visible";
      if (onReady) onReady(user, record);
    } catch {
      await signOut(auth);
      window.location.href = "/franchise/login.html";
    }
  });
}
