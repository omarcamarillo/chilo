import { signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { auth, googleProvider } from "./firebase-config.js";

export const LOCAL_USERS_KEY = "nc_saldos_local_users_v1";
export const LOCAL_SESSION_KEY = "nc_saldos_local_session_v1";

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export async function hashSecret(text) {
  const enc = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function getLocalUsers() {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_USERS_KEY));
    return Array.isArray(list) ? list : [];
  } catch { return []; }
}

export function saveLocalUsers(list) {
  localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(list));
}

export function getSavedLocalSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_SESSION_KEY));
    return saved && saved.mode === "local" && saved.id ? saved : null;
  } catch { return null; }
}

export function setSavedLocalSession(session) {
  localStorage.setItem(LOCAL_SESSION_KEY, JSON.stringify(session));
}

export function clearSavedLocalSession() {
  localStorage.removeItem(LOCAL_SESSION_KEY);
}

export async function loginWithGooglePopup() {
  return signInWithPopup(auth, googleProvider);
}

export async function registerLocalAccount({ displayName, username, password }) {
  const cleanName = String(displayName || "").trim();
  const cleanUser = String(username || "").trim().toLowerCase();
  if (!cleanName || !cleanUser || String(password || "").length < 4) {
    throw new Error("Completa todos los campos y usa al menos 4 caracteres en la contraseña.");
  }
  const users = getLocalUsers();
  if (users.some((u) => u.username === cleanUser)) {
    throw new Error("Ese usuario o correo local ya está registrado.");
  }
  const passHash = await hashSecret(password);
  const newUser = { id: "local_" + uid(), displayName: cleanName, username: cleanUser, passHash, createdAt: Date.now() };
  users.push(newUser);
  saveLocalUsers(users);
  const session = { mode: "local", id: newUser.id, label: newUser.displayName };
  setSavedLocalSession(session);
  return session;
}

export async function loginLocalAccount({ username, password }) {
  const cleanUser = String(username || "").trim().toLowerCase();
  const passHash = await hashSecret(password || "");
  const found = getLocalUsers().find((u) => u.username === cleanUser && u.passHash === passHash);
  if (!found) throw new Error("Usuario o contraseña local incorrectos.");
  const session = { mode: "local", id: found.id, label: found.displayName };
  setSavedLocalSession(session);
  return session;
}

export async function performLogout() {
  clearSavedLocalSession();
  if (auth.currentUser) {
    try { await signOut(auth); } catch {}
  }
}
