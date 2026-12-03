import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import { getAuth, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

export const firebaseConfig = {
  apiKey: "AIzaSyCzmbK6b2N3qR7Y6LEC8UVKlJxh5NMOdO8",
  authDomain: "control-comercial-327d8.firebaseapp.com",
  projectId: "control-comercial-327d8",
  storageBucket: "control-comercial-327d8.firebasestorage.app",
  messagingSenderId: "504798165390",
  appId: "1:504798165390:web:66797f40855c18af3a8cdf"
};

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
export const firestore = getFirestore(app);
