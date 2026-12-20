// Deena Studio Firebase client integration (Auth + Firestore; no Firebase Storage).
import { auth, db } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, sendPasswordResetEmail,
  updateProfile, setPersistence, browserLocalPersistence
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  doc, getDoc, setDoc, collection, addDoc, getDocs, query,
  orderBy, limit, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

await setPersistence(auth, browserLocalPersistence);

async function ensureUserProfile(user, displayName = "") {
  const profileRef = doc(db, "users", user.uid);
  const snapshot = await getDoc(profileRef);
  if (!snapshot.exists()) {
    await setDoc(profileRef, {
      email: user.email || "",
      name: displayName || user.displayName || user.email?.split("@")[0] || "Deena Studio User",
      role: "user",
      createdAt: serverTimestamp()
    });
  }
  return profileRef;
}

export async function registerWithEmail(email, password, name) {
  const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (name?.trim()) await updateProfile(credential.user, { displayName: name.trim() });
  await ensureUserProfile(credential.user, name);
  return credential.user;
}
export async function loginWithEmail(email, password) {
  const credential = await signInWithEmailAndPassword(auth, email.trim(), password);
  await ensureUserProfile(credential.user);
  return credential.user;
}
export async function loginWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const credential = await signInWithPopup(auth, provider);
  await ensureUserProfile(credential.user);
  return credential.user;
}
export const observeAuth = callback => onAuthStateChanged(auth, callback);
export const logout = () => signOut(auth);
export async function resetPassword(email) {
 const value=String(email||"").trim();
 if(!value) throw new Error("अपना ईमेल लिखें।");
 await sendPasswordResetEmail(auth,value);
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
