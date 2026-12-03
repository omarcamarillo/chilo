import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { auth } from "./firebase-config.js";
import { getSavedLocalSession, loginWithGooglePopup, loginLocalAccount, registerLocalAccount } from "./auth.js";

const msgBox = document.getElementById("authMessage");
const googleBtn = document.getElementById("googleLoginBtn");
const loginForm = document.getElementById("localLoginForm");
const registerForm = document.getElementById("localRegisterForm");
const tabLogin = document.getElementById("tabLocalLogin");
const tabRegister = document.getElementById("tabLocalRegister");

let redirected = false;
function goToDashboard() {
  if (redirected) return;
  redirected = true;
  window.location.replace("index.html");
}

function showMessage(text) {
  msgBox.textContent = text;
  msgBox.classList.add("show");
}

function clearMessage() {
  msgBox.textContent = "";
  msgBox.classList.remove("show");
}

tabLogin.addEventListener("click", () => {
  clearMessage();
  tabLogin.classList.add("active");
  tabRegister.classList.remove("active");
  loginForm.classList.remove("hidden");
  registerForm.classList.add("hidden");
});

tabRegister.addEventListener("click", () => {
  clearMessage();
  tabRegister.classList.add("active");
  tabLogin.classList.remove("active");
  registerForm.classList.remove("hidden");
  loginForm.classList.add("hidden");
});

googleBtn.addEventListener("click", async () => {
  clearMessage();
  googleBtn.disabled = true;
  try {
    await loginWithGooglePopup();
    goToDashboard();
  } catch (err) {
    showMessage("No se pudo iniciar sesión con Google: " + (err?.message || "revisa Firebase Auth."));
  } finally {
    googleBtn.disabled = false;
  }
});

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessage();
  try {
    await loginLocalAccount({ username: document.getElementById("loginUser").value, password: document.getElementById("loginPass").value });
    goToDashboard();
  } catch (err) {
    showMessage(err.message);
  }
});

registerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  clearMessage();
  try {
    await registerLocalAccount({
      displayName: document.getElementById("regName").value,
      username: document.getElementById("regUser").value,
      password: document.getElementById("regPass").value
    });
    goToDashboard();
  } catch (err) {
    showMessage(err.message);
  }
});

onAuthStateChanged(auth, (user) => {
  if (user || getSavedLocalSession()) goToDashboard();
});
