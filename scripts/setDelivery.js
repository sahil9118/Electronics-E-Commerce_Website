/**
 * One-time script to grant Firebase Auth Custom Claim { delivery: true }
 * Usage: node scripts/setDelivery.js rider@gmail.com [optionalPassword]
 */
import admin from "firebase-admin";
import { existsSync, readFileSync } from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serviceAccountPath = path.join(__dirname, "..", "serviceAccountKey.json");

if (!existsSync(serviceAccountPath)) {
  console.error(`Error: Service account key not found at:\n  ${serviceAccountPath}`);
  console.error("Download it from Firebase Console -> Project Settings -> Service accounts -> Generate new private key.");
  process.exit(1);
}

const serviceAccount = JSON.parse(readFileSync(serviceAccountPath, "utf8"));
console.log(`Connected to Firebase project: ${serviceAccount.project_id}`);

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

async function setDeliveryClaim(email, password) {
  if (!email) {
    console.error("Usage: node scripts/setDelivery.js <delivery-email> [optional-password]");
    process.exit(1);
  }

  try {
    let user;
    try {
      user = await admin.auth().getUserByEmail(email);
    } catch (err) {
      if (err.code === "auth/user-not-found" && password) {
        user = await admin.auth().createUser({ email, password });
        console.log(`Created new delivery user ${email} (UID: ${user.uid})`);
      } else {
        throw err;
      }
    }

    await admin.auth().setCustomUserClaims(user.uid, { delivery: true });
    console.log(`Success: { delivery: true } claim set for ${email} (UID: ${user.uid})`);
    process.exit(0);
  } catch (err) {
    console.error("Failed to set delivery claim:", err.message);
    process.exit(1);
  }
}

setDeliveryClaim(process.argv[2], process.argv[3]);
