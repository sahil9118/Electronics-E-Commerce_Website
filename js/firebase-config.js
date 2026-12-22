import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";
import { getFunctions } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-functions.js";

const firebaseConfig = {
  apiKey: "AIzaSyBvP8aSRgYKXp6w1Jr3PCpTAbuxS1ZK9UM",
  authDomain: "electronics-ecommerce-c05da.firebaseapp.com",
  projectId: "electronics-ecommerce-c05da",
  storageBucket: "electronics-ecommerce-c05da.firebasestorage.app",
  messagingSenderId: "208548973634",
  appId: "1:208548973634:web:8cc750b26b501ac2c3f1db",
  measurementId: "G-3574JRT9D5"
};

// Firebase Auth persistence is keyed by app name. Keep each panel's sign-in
// separate even though all panels use the same Firebase project and data.
const path = window.location.pathname;
const panelName = path.includes("/admin/")
  ? "ElectroMartAdmin"
  : path.includes("/delivery/")
    ? "ElectroMartDelivery"
    : null;
const app = panelName ? initializeApp(firebaseConfig, panelName) : initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);
export default app;
