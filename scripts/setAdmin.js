/**
 * One-time script to grant Firebase Auth Custom Claim { admin: true }
 * Usage: node scripts/setAdmin.js admin@gmail.com [optionalPassword]
 */
import admin from "firebase-admin";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serviceAccountPath = path.join(__dirname, "..", "serviceAccountKey.json");

if (!existsSync(serviceAccountPath)) {
  console.error(`Error: Service account key not found at:\n  ${serviceAccountPath}`);
  console.error("Download it from Firebase Console -> Project Settings -> Service accounts -> Generate new private key, and save it as serviceAccountKey.json.");
  process.exit(1);
}

const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, "utf8"));
console.log(`Connected to Firebase project: ${serviceAccount.project_id}`);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

async function setAdminClaim(email, password) {
  if (!email) {
    console.error("Usage: node scripts/setAdmin.js <admin-email> [optional-password]");
    process.exit(1);
  }

  try {
    let user;
    try {
      user = await admin.auth().getUserByEmail(email);
      if (password) {
        await admin.auth().updateUser(user.uid, { password });
      }
    } catch (err) {
      if (err.code === "auth/user-not-found" && password) {
        user = await admin.auth().createUser({ email, password });
        console.log(`Created new user ${email} (UID: ${user.uid})`);
      } else {
        throw err;
      }
    }

    await admin.auth().setCustomUserClaims(user.uid, { admin: true });
    console.log(`Success: { admin: true } claim set for ${email} (UID: ${user.uid})`);
    process.exit(0);
  } catch (err) {
    console.error("Failed to set admin claim:", err.message);
    process.exit(1);
  }
}

setAdminClaim(process.argv[2], process.argv[3]);
