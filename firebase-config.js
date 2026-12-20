// Deena Studio Firebase Web SDK configuration.
// Web config values are identifiers, not server credentials.
// Restrict this API key in Google Cloud and enable Firebase App Check before production.
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-storage.js";

export const firebaseConfig = Object.freeze({
  apiKey: "AIzaSyDpyZ2JiVMvV5xzy59YGm3BMAEwGJuk69s",
  authDomain: "deena-studio.firebaseapp.com",
  projectId: "deena-studio",
  storageBucket: "deena-studio.firebasestorage.app",
  messagingSenderId: "1046859214151",
  appId: "1:1046859214151:web:e35f0be304c874fd92b062",
  measurementId: "G-WBF8VV9LM6"
});

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp);
export const storage = getStorage(firebaseApp);
