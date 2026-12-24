import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, getIdTokenResult, setPersistence, browserSessionPersistence } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js';

const firebaseConfig = {
  apiKey: 'AIzaSyBvP8aSRgYKXp6w1Jr3PCpTAbuxS1ZK9UM',
  authDomain: 'electronics-ecommerce-c05da.firebaseapp.com',
  projectId: 'electronics-ecommerce-c05da',
  storageBucket: 'electronics-ecommerce-c05da.firebasestorage.app',
  messagingSenderId: '208548973634',
  appId: '1:208548973634:web:8cc750b26b501ac2c3f1db'
};

const app = initializeApp(firebaseConfig, 'ElectroMartSuperAdmin');
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);

export const currentUser = () => new Promise((resolve) => {
  let stop = () => {};
  stop = onAuthStateChanged(auth, (user) => { stop(); resolve(user); }, () => { stop(); resolve(null); });
});

export async function hasSuperAdminRole(user) {
  if (!user) return false;
  const token = await getIdTokenResult(user, true);
  return token.claims.role === 'super_admin';
}

export async function login(email, password) {
  await setPersistence(auth, browserSessionPersistence);
  const credential = await signInWithEmailAndPassword(auth, email, password);
  if (!(await hasSuperAdminRole(credential.user))) {
    await signOut(auth);
    throw new Error('This account does not have Super Admin access.');
  }
  return credential.user;
}

export async function logout() {
  document.documentElement.style.visibility = 'hidden';
  sessionStorage.clear();
  await signOut(auth);
  location.replace('/super-admin/login.html');
}

export async function requireRole() {
  const user = await currentUser();
  if (!user) { location.replace('/super-admin/login.html'); return null; }
  try {
    if (!(await hasSuperAdminRole(user))) {
      await signOut(auth);
      location.replace('/super-admin/login.html?denied=1');
      return null;
    }
  } catch {
    await signOut(auth);
    location.replace('/super-admin/login.html');
    return null;
  }
  if (auth.currentUser !== user) return null;
  return user;
}

export async function api(path, options = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in to continue.');
  const response = await fetch(`/api/super-admin/${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${await user.getIdToken(true)}`, ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}
