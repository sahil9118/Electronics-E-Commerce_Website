import { auth, db } from "./firebase-config.js";
import { showToast } from "./navbar.js?v=20261231-align1";
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  updateProfile,
  getIdTokenResult,
  signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const BLOCKED_ADMIN_EMAILS = ["admin@gmail.com"];

async function ensureUserDocument(user) {
  const userRef = doc(db, "users", user.uid);
  const snap = await getDoc(userRef);
  if (!snap.exists()) {
    await setDoc(userRef, {
      uid: user.uid,
      fullName: user.displayName || "Customer",
      email: user.email || "",
      mobile: "",
      role: "customer",
      createdAt: serverTimestamp()
    });
  }
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isStrongPassword(password) {
  return /^(?=.*[A-Za-z])(?=.*\d).{6,}$/.test(password);
}

function getAuthErrorMessage(code) {
  const map = {
    "auth/email-already-in-use": "An account with this email already exists.",
    "auth/invalid-email": "Please enter a valid email address.",
    "auth/weak-password": "Password must be at least 6 characters with letters and numbers.",
    "auth/user-not-found": "No account found with this email.",
    "auth/wrong-password": "Incorrect password. Please try again.",
    "auth/invalid-credential": "Invalid email or password.",
    "auth/too-many-requests": "Too many failed attempts. Please try again later."
  };
  return map[code] || `Error: ${code || "Authentication failed. Please try again."}`;
}

// Registration Handler
const registerForm = document.getElementById("registerForm");
if (registerForm) {
  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fullName = document.getElementById("fullName").value.trim();
    const email = document.getElementById("email").value.trim();
    const mobile = document.getElementById("mobile").value.trim();
    const password = document.getElementById("password").value;
    const confirmPassword = document.getElementById("confirmPassword").value;
    const submitBtn = document.getElementById("registerBtn");

    if (fullName.length < 2) {
      return showToast("Please enter your full name.", "error");
    }
    if (!isValidEmail(email)) {
      return showToast("Please enter a valid email address.", "error");
    }
    if (BLOCKED_ADMIN_EMAILS.includes(email.toLowerCase())) {
      return showToast("Admin email cannot be used for customer registration.", "error");
    }
    if (!/^\d{10}$/.test(mobile)) {
      return showToast("Please enter a valid 10-digit mobile number.", "error");
    }
    if (!isStrongPassword(password)) {
      return showToast("Password must be at least 6 characters and include a letter and a number.", "error");
    }
    if (password !== confirmPassword) {
      return showToast("Passwords do not match.", "error");
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Creating Account...";

    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: fullName });

      await setDoc(doc(db, "users", cred.user.uid), {
        uid: cred.user.uid,
        fullName,
        email,
        mobile,
        role: "customer",
        createdAt: serverTimestamp()
      });

      await signOut(auth);
      showToast("Registration successful! Please login.", "success");
      setTimeout(() => {
        window.location.href = "login.html";
      }, 1200);
    } catch (err) {
      showToast(getAuthErrorMessage(err.code), "error");
      submitBtn.disabled = false;
      submitBtn.textContent = "Create Account";
    }
  });
}

// Login Handler
const loginForm = document.getElementById("loginForm");
if (loginForm) {
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    const submitBtn = document.getElementById("loginBtn");

    if (!isValidEmail(email)) {
      return showToast("Please enter a valid email address.", "error");
    }
    if (BLOCKED_ADMIN_EMAILS.includes(email.toLowerCase())) {
      window.location.href = "admin/login.html";
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Signing in...";

    try {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const tokenResult = await getIdTokenResult(cred.user, true);
      if (tokenResult.claims.admin === true) {
        await signOut(auth);
        window.location.href = "admin/login.html";
        return;
      }
      await ensureUserDocument(cred.user);
      showToast("Login successful!", "success");
      setTimeout(() => {
        window.location.href = "index.html";
      }, 800);
    } catch (err) {
      showToast(getAuthErrorMessage(err.code), "error");
      submitBtn.disabled = false;
      submitBtn.textContent = "Login";
    }
  });
}

// Forgot Password Handler
const forgotForm = document.getElementById("forgotPasswordForm");
if (forgotForm) {
  forgotForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("email").value.trim();
    const submitBtn = document.getElementById("resetBtn");

    if (!isValidEmail(email)) {
      return showToast("Please enter a valid email address.", "error");
    }
    if (BLOCKED_ADMIN_EMAILS.includes(email.toLowerCase())) {
      return showToast("Please reset admin passwords from the Admin Login page.", "error");
    }

    submitBtn.disabled = true;
    submitBtn.textContent = "Sending...";

    try {
      await sendPasswordResetEmail(auth, email);
      showToast("Password reset email sent! Check your inbox.", "success");
      forgotForm.reset();
    } catch (err) {
      showToast(getAuthErrorMessage(err.code), "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Send Reset Link";
    }
  });
}
