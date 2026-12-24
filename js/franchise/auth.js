import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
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
    await signOut(auth);
    throw new Error("Access denied. Active franchise account required.");
  }
  return { user: cred.user, franchise: record };
}

export async function franchiseLogout() {
  document.documentElement.style.visibility = "hidden";
  await signOut(auth);
  window.location.replace("/franchise/login.html");
}

export function requireFranchise(onReady) {
  document.documentElement.style.visibility = "hidden";
  let ready = false;
  onAuthStateChanged(auth, async (user) => {
    if (!user) {
      window.location.replace("/franchise/login.html");
      return;
    }
    try {
      const record = await getFranchiseRecord(user);
      if (!record) {
        window.location.replace("/franchise/login.html?denied=1");
        return;
      }
      if (auth.currentUser !== user) return;
      document.documentElement.style.removeProperty("visibility");
      if (!ready && onReady) onReady(user, record);
      ready = true;
    } catch {
      window.location.replace("/franchise/login.html?denied=1");
    }
  });
}
