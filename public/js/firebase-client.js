// Deena Studio Firebase Authentication + Firestore profile integration.
import { auth, db } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  signOut, onAuthStateChanged, sendPasswordResetEmail,
  updateProfile, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc, getDoc, setDoc, collection, addDoc, getDocs, query,
  orderBy, limit, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

await setPersistence(auth, browserLocalPersistence);

// Complete a Google redirect sign-in after the browser returns to Deena Studio.
// A failed profile write is surfaced to the user; signing in again retries it.
export const googleRedirectReady = getRedirectResult(auth).then(async result => {
  if (result?.user) await ensureUserProfile(result.user);
  return result?.user || null;
}).catch(error => {
  console.error("Google redirect sign-in failed:", error);
  throw error;
});

async function ensureUserProfile(user, displayName = "") {
  if (!user?.uid) throw new Error("Firebase user information is missing.");
  const profileRef = doc(db, "users", user.uid);
  const snapshot = await getDoc(profileRef);
  const name = String(displayName || user.displayName || user.email?.split("@")[0] || "Deena Studio User").trim();
  if (!snapshot.exists()) {
    await setDoc(profileRef, {
      email: user.email || "",
      name,
      role: "user",
      createdAt: serverTimestamp()
    });
  } else {
    // Repair/update only user-editable fields; never overwrite role or server fields.
    await setDoc(profileRef, { email: user.email || "", name }, { merge: true });
  }
  return profileRef;
}

export async function registerWithEmail(email, password, name) {
  const cleanEmail = String(email || "").trim();
  const cleanName = String(name || "").trim();
  if (!cleanName) throw new Error("कृपया अपना नाम लिखें।");
  if (!cleanEmail) throw new Error("कृपया सही ईमेल लिखें।");
  if (String(password || "").length < 6) throw new Error("पासवर्ड कम से कम 6 अक्षरों का होना चाहिए।");
  const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  try {
    await updateProfile(credential.user, { displayName: cleanName });
    await ensureUserProfile(credential.user, cleanName);
  } catch (error) {
    // Keep the authenticated account so the next login can retry profile creation.
    throw new Error("आपका Firebase अकाउंट बन गया है, लेकिन प्रोफाइल सेव नहीं हुई। कृपया Firebase Firestore सेटिंग जाँचें और इसी ईमेल से Login करें; प्रोफाइल फिर सेव करने की कोशिश होगी।", { cause: error });
  }
  return credential.user;
}

export async function loginWithEmail(email, password) {
  const cleanEmail = String(email || "").trim();
  if (!cleanEmail || !password) throw new Error("ईमेल और पासवर्ड दोनों भरें।");
  const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
  await ensureUserProfile(credential.user);
  return credential.user;
}

export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  if (mobile) {
    await signInWithRedirect(auth, provider);
    return null;
  }
  try {
    const credential = await signInWithPopup(auth, provider);
    await ensureUserProfile(credential.user);
    return credential.user;
  } catch (error) {
    if (["auth/popup-blocked", "auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(error?.code)) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw error;
  }
}

export const observeAuth = callback => onAuthStateChanged(auth, callback);
export const logout = () => signOut(auth);

export async function resetPassword(email) {
  const value = String(email || "").trim();
  if (!value) throw new Error("पासवर्ड रीसेट करने से पहले अपना ईमेल लिखें।");
  await sendPasswordResetEmail(auth, value);
}

export async function saveProject({ name = "", type = "video", prompt = "", status = "draft" } = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("Please sign in first.");
  const ref = await addDoc(collection(db, "users", user.uid, "projects"), {
    name: String(name).slice(0, 120),
    type: String(type).slice(0, 40),
    prompt: String(prompt).slice(0, 12000),
    status: String(status).slice(0, 40),
    createdAt: serverTimestamp()
  });
  return ref.id;
}

export async function listProjects() {
  const user = auth.currentUser;
  if (!user) throw new Error("Please sign in first.");
  const snap = await getDocs(query(
    collection(db, "users", user.uid, "projects"),
    orderBy("createdAt", "desc"), limit(50)
  ));
  return snap.docs.map(item => ({ id: item.id, ...item.data() }));
}
