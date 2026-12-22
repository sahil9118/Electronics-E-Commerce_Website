import { db } from "../firebase-config.js";
import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/**
 * Auto-seeding is disabled so deleted/cleared products are never recreated.
 * Returns whatever product documents currently exist in Firestore.
 */
export async function ensureProductsSeeded() {
  const snap = await getDocs(collection(db, "products"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
