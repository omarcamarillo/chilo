import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import { auth } from "./firebase-config.js";
import { getSavedLocalSession, performLogout, uid } from "./auth.js";
import {
  emptyState, subscribeStore, saveClientRecord, deleteClientRecord, saveMoveRecord, saveLayawayRecord, deleteLayawayRecords
} from "./firestore-store.js";

let currentSession = null;
let unsubscribeStore = null;
let db = emptyState();
let activePerson = null;
let activeLayawayKey = null;
let profileReturn = "credit";
let currentViewId = "home";

const money = (n) => new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(Number(n) || 0);
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const person = (id) => db.clients.find((x) => x.id === id);
const layCustomer = (x) => x.customer || person(x.clientId) || { name: x.clientName || "Cliente", phone: x.phone || "", town: x.town || "", notes: x.notes || "" };
const layName = (x) => layCustomer(x).name || "Cliente";
const layGroupKey = (x) => x.clientId || `${(layCustomer(x).name || "").trim().toLowerCase()}|${(layCustomer(x).phone || "").trim()}|${(layCustomer(x).town || "").trim().toLowerCase()}`;
const movesFor = (id) => db.moves.filter((x) => x.clientId === id);
const balance = (id) => movesFor(id).reduce((s, m) => s + (m.type === "credit" ? Number(m.amount) : -Number(m.amount)), 0);
const paidTotal = () => db.moves.filter((m) => m.type === "payment" || m.type === "layaway_payment").reduce((s, m) => s + Number(m.amount), 0);
const dt = (v) => new Date(v).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" });
const getLayawayRate = (total) => (total > 5000 ? 0.35 : 0.20);

function moveClientInfo(m) {
  const c = person(m.clientId);
  return { name: c?.name || m.clientName || "Cliente", phone: c?.phone || m.clientPhone || "Sin teléfono", town: c?.town || m.clientTown || "Sin localidad", notes: c?.notes || m.clientNotes || "" };
}

function setStatusBadge(mode, text) {
  document.getElementById("sessionLabel").textContent = text;
  document.getElementById("sessionDot").classList.toggle("cloud", mode === "cloud");
}

function openModal(id) { document.getElementById(id).classList.add("open"); }
window.closeModal = function (id) { document.getElementById(id).classList.remove("open"); };

window.showView = function (id) {
  document.querySelectorAll(".view").forEach((x) => x.classList.add("hidden"));
  document.getElementById(id).classList.remove("hidden");
  document.getElementById("summaryStats").classList.toggle("hidden", id !== "home");
  const navMatch = id === "profile" ? profileReturn : id;
  document.querySelectorAll("[data-view]").forEach((x) => x.classList.toggle("active", x.dataset.view === navMatch));
  currentViewId = id;
  renderAll();
};

document.querySelectorAll("[data-view]").forEach((b) => b.addEventListener("click", () => showView(b.dataset.view)));

window.openPerson = function (kind, id = "") {
  if (kind === "layaway") return openNewLay("");
  document.getElementById("personId").value = id;
  const c = id ? person(id) : null;
  document.getElementById("personTitle").textContent = c ? "Editar cliente" : "Nuevo cliente";
  document.getElementById("pName").value = c?.name || "";
  document.getElementById("pPhone").value = c?.phone || "";
  document.getElementById("pTown").value = c?.town || "";
  document.getElementById("pNotes").value = c?.notes || "";
  document.getElementById("personModal").dataset.kind = kind;
  document.getElementById("modalDeletePersonBtn").classList.toggle("hidden", !c);
  openModal("personModal");
};

window.editPerson = (id) => openPerson(person(id)?.kind || "credit", id);

window.savePerson = async function () {
  const name = pName.value.trim();
  if (!name) return alert("Escribe el nombre del cliente.");
  const id = personId.value;
  const existing = id ? person(id) : null;
  const record = {
    id: existing ? existing.id : uid(),
    name, phone: pPhone.value.trim(), town: pTown.value.trim(), notes: pNotes.value.trim(),
    kind: existing?.kind || document.getElementById("personModal").dataset.kind || "credit",
    limit: existing?.limit || 0, createdAt: existing?.createdAt || Date.now()
  };
  closeModal("personModal");
  db = await saveClientRecord(currentSession, record);
  renderAll();
};

window.deletePerson = async function (id) {
  const c = person(id);
  if (!c || !confirm(`¿Borrar a "${c.name}" y sus movimientos?`)) return;
  const relatedMoveIds = movesFor(id).map((m) => m.id);
  closeModal("personModal");
  if (activePerson === id) activePerson = null;
  db = await deleteClientRecord(currentSession, id, relatedMoveIds);
  renderAll();
  if (currentViewId === "profile") showView(profileReturn || "credit");
};

window.deleteLayawayGroup = async function (groupKey) {
  const items = db.layaways.filter((x) => layGroupKey(x) === groupKey);
  if (!items.length || !confirm(`¿Borrar los apartados de "${layName(items[0])}"?`)) return;
  db = await deleteLayawayRecords(currentSession, items.map((x) => x.id));
  renderAll();
  if (currentViewId === "profile") showView("layaways");
};

window.renderPeople = function (kind) {
  const q = (creditSearch.value || "").trim().toLowerCase();
  const a = db.clients.filter((c) => (c.kind || "credit") === kind && String(c.name || "").toLowerCase().includes(q));
  creditList.innerHTML = a.length
    ? a.map((c) => `
        <article class="person" onclick="openProfile('${c.id}')">
          <div class="row"><h3>${esc(c.name)}</h3><span class="tag">${esc(c.town || "Sin localidad")}</span></div>
          <div class="muted">${esc(c.phone || "Sin teléfono")}</div>
          <div class="money amount-pos">${money(balance(c.id))}</div>
          <div class="muted">Saldo pendiente · Toca para abrir su cuenta</div>
        </article>
      `).join("")
    : '<div class="empty">No hay clientes en esta sección todavía.</div>';
};

window.openProfile = function (id) {
  activePerson = id;
  activeLayawayKey = null;
  profileReturn = person(id)?.kind === "layaway" ? "layaways" : "credit";
  document.getElementById("profileHeaderActions").innerHTML = `
    <button class="action-btn secondary small" onclick="editPerson(activePerson)">Editar datos</button>
    <button class="action-btn danger small" onclick="deletePerson(activePerson)">Borrar cliente</button>
  `;
  showView("profile");
  renderProfile();
};

function renderProfile() {
  const c = person(activePerson);
  if (!c) return;
  const ms = movesFor(c.id).sort((a, b) => b.date - a.date);
  const credits = ms.filter((m) => m.type === "credit").reduce((s, m) => s + Number(m.amount), 0);
  const payments = ms.filter((m) => m.type === "payment").reduce((s, m) => s + Number(m.amount), 0);
  profileContent.innerHTML = `
    <div class="profile-card">
      <div class="profile-top">
        <div><h2>${esc(c.name)}</h2><div class="muted">${esc(c.phone || "Sin teléfono")} · ${esc(c.town || "Sin localidad")}</div><p class="muted">${esc(c.notes || "Sin observaciones")}</p></div>
        <span class="tag">Crédito</span>
      </div>
      <div class="profile-metrics">
        <div class="metric"><small>Saldo pendiente</small><b class="amount-pos">${money(balance(c.id))}</b></div>
        <div class="metric"><small>Total a crédito</small><b>${money(credits)}</b></div>
        <div class="metric"><small>Total abonado</small><b>${money(payments)}</b></div>
      </div>
      <div class="actions">
        <button class="action-btn" onclick="openMove('${c.id}','credit')">＋ Crédito</button>
        <button class="action-btn good" onclick="openMove('${c.id}','payment')">＋ Registrar abono</button>
      </div>
    </div>
    <div class="section-head" style="margin-top:18px"><h2>Cuenta e historial</h2></div>
    <div class="panel">
      ${ms.length ? ms.map((m) => `<div class="activity"><div class="row"><b>${m.type === "credit" ? "Crédito" : "Abono"} · ${esc(m.note || "Sin concepto")}</b><b class="${m.type === "credit" ? "amount-pos" : "amount-neg"}">${m.type === "credit" ? "+" : "−"}${money(m.amount)}</b></div><div class="muted">${dt(m.date)} ${m.method ? "· " + esc(m.method) : ""}</div></div>`).join("") : '<div class="empty">Aún no hay movimientos.</div>'}
    </div>
  `;
}

window.openMove = function (id, type) {
  mPerson.value = id; mType.value = type;
  moveTitle.textContent = type === "credit" ? "Nuevo crédito" : "Registrar abono";
  mNote.value = ""; mAmount.value = "";
  methodWrap.classList.toggle("hidden", type === "credit");
  openModal("moveModal");
};

window.saveMove = async function () {
  const id = mPerson.value;
  const type = mType.value;
  const amount = Number(mAmount.value);
  const note = mNote.value.trim();
  if (!(amount > 0)) return alert("Ingresa un importe válido.");
  const c = person(id);
  const move = {
    id: uid(), clientId: id, clientName: c?.name || "Cliente", clientPhone: c?.phone || "",
    clientTown: c?.town || "", clientNotes: c?.notes || "", type, amount, note, date: Date.now(),
    method: type === "payment" ? mMethod.value : ""
  };
  closeModal("moveModal");
  db = await saveMoveRecord(currentSession, move);
  renderAll();
};

function getLayawayGroups() {
  const groups = new Map();
  db.layaways.filter((x) => !x.done).sort((a, b) => b.date - a.date).forEach((x) => {
    const key = layGroupKey(x);
    if (!groups.has(key)) groups.set(key, { key, customer: layCustomer(x), items: [] });
    groups.get(key).items.push(x);
  });
  return [...groups.values()];
}

window.renderLayaways = function () {
  const q = (laySearch.value || "").trim().toLowerCase();
  const groups = getLayawayGroups().filter((g) => (g.customer.name || "").toLowerCase().includes(q));
  layList.innerHTML = groups.length
    ? groups.map((g) => {
        const total = g.items.reduce((s, x) => s + Number(x.total || 0), 0);
        const paid = g.items.reduce((s, x) => s + Number(x.paid || 0), 0);
        return `<article class="person" onclick="openLayawayProfile('${esc(g.key)}')">
          <div class="row"><h3>${esc(g.customer.name || "Cliente")}</h3><span class="tag green">Activo</span></div>
          <div class="muted">${esc(g.customer.phone || "Sin teléfono")} · ${esc(g.customer.town || "Sin localidad")}</div>
          <div class="money amount-pos">${money(Math.max(0, total - paid))}</div>
          <div class="muted">Restante · Toca para ver abonos</div>
        </article>`;
      }).join("")
    : '<div class="empty">No hay clientes con apartados activos.</div>';
};

window.openLayawayProfile = function (groupKey) {
  activeLayawayKey = groupKey;
  activePerson = null;
  profileReturn = "layaways";
  document.getElementById("profileHeaderActions").innerHTML = `<button class="action-btn danger small" onclick="deleteLayawayGroup('${esc(groupKey)}')">Borrar apartado</button>`;
  showView("profile");
  renderLayawayProfile();
};

function renderLayawayProfile() {
  const group = getLayawayGroups().find((g) => g.key === activeLayawayKey);
  if (!group) return;
  const cust = group.customer;
  const total = group.items.reduce((s, x) => s + Number(x.total || 0), 0);
  const paid = group.items.reduce((s, x) => s + Number(x.paid || 0), 0);
  const primaryLay = group.items[0];
  const allPayments = group.items.flatMap((x) => (x.payments || []).map((p) => ({ ...p, layawayItem: x.item }))).sort((a, b) => b.date - a.date);
  profileContent.innerHTML = `
    <div class="profile-card">
      <div class="profile-top"><div><h2>${esc(cust.name)}</h2><div class="muted">${esc(cust.phone || "Sin teléfono")} · ${esc(cust.town || "Sin localidad")}</div></div><span class="tag accent">Apartado</span></div>
      <div class="profile-metrics">
        <div class="metric"><small>Total apartado</small><b>${money(total)}</b></div>
        <div class="metric"><small>Total abonado</small><b>${money(paid)}</b></div>
        <div class="metric"><small>Restante</small><b class="amount-pos">${money(Math.max(0, total - paid))}</b></div>
      </div>
      <div class="actions">
        ${primaryLay ? `<button class="action-btn good" onclick="openLayPay('${primaryLay.id}')">＋ Registrar abono</button><button class="action-btn secondary" onclick="completeLay('${primaryLay.id}')">Marcar entregado</button>` : ""}
      </div>
    </div>
    <div class="section-head" style="margin-top:18px"><h2>Abonos del apartado</h2></div>
    <div class="panel">${allPayments.length ? allPayments.map((p) => `<div class="activity"><div class="row"><div><b>${esc(p.method || "Abono")} · ${esc(p.layawayItem || "Apartado")}</b><div class="muted">${dt(p.date)}</div></div><b class="amount-neg">−${money(p.amount)}</b></div></div>`).join("") : '<div class="empty">Aún no hay abonos.</div>'}</div>
  `;
}

window.openLayPay = function (id) {
  const x = db.layaways.find((a) => a.id === id);
  if (!x) return;
  lpId.value = id;
  lpAmount.value = Math.max(0, Number(x.total) - Number(x.paid)).toFixed(2);
  openModal("layPayModal");
};

window.saveLayPay = async function () {
  const x = db.layaways.find((a) => a.id === lpId.value);
  const v = Number(lpAmount.value);
  if (!x || !(v > 0) || v > Number(x.total) - Number(x.paid)) return alert("Revisa el importe.");
  const updatedLay = { ...x, paid: Number(x.paid) + v, payments: [...(x.payments || []), { amount: v, method: lpMethod.value, date: Date.now() }] };
  const cust = layCustomer(x);
  const move = {
    id: uid(), clientId: x.clientId || null, clientName: cust.name || "Cliente", clientPhone: cust.phone || "",
    clientTown: cust.town || "", clientNotes: "", type: "layaway_payment", amount: v,
    note: "Abono a apartado: " + x.item, method: lpMethod.value, date: Date.now()
  };
  closeModal("layPayModal");
  db = await saveLayawayRecord(currentSession, updatedLay);
  db = await saveMoveRecord(currentSession, move);
  renderAll();
};

window.completeLay = async function (id) {
  if (!confirm("¿Marcar este apartado como entregado y cerrarlo?")) return;
  db = await deleteLayawayRecords(currentSession, [id]);
  renderAll();
};

window.addLayItemRow = function (name = "", price = "") {
  const row = document.createElement("div");
  row.className = "lay-item-row";
  row.innerHTML = `<input type="text" class="lay-item-name" placeholder="Nombre del artículo" value="${esc(name)}"><input type="number" class="lay-item-price" placeholder="Precio" min="0" step=".01" value="${price}" oninput="syncTotalFromItems()"><button type="button" class="action-btn secondary small" onclick="this.closest('.lay-item-row').remove();syncTotalFromItems()">✕</button>`;
  layItemsList.appendChild(row);
};

window.syncTotalFromItems = function () {
  const sum = [...document.querySelectorAll("#layItemsList .lay-item-row")].reduce((acc, r) => acc + (Number(r.querySelector(".lay-item-price")?.value) || 0), 0);
  if (sum > 0) lTotal.value = sum.toFixed(2);
  calcLay(true);
};

window.calcLay = function () {
  const total = Number(lTotal.value);
  const rate = getLayawayRate(total);
  const days = total > 900 ? 30 : 15;
  const dep = total * rate;
  lDeposit.value = dep.toFixed(2);
  lRule.textContent = `Anticipo sugerido: ${Math.round(rate * 100)}% (${money(dep)}). Plazo automático: ${days} días.`;
  const d = new Date(); d.setDate(d.getDate() + days);
  lDeadline.textContent = "Fecha límite estimada: " + d.toLocaleDateString("es-MX");
};

window.openNewLay = function () {
  layItemsList.innerHTML = "";
  addLayItemRow("", "");
  lName.value = ""; lPhone.value = ""; lTown.value = ""; lTotal.value = ""; lDeposit.value = "";
  lCreated.value = new Date().toLocaleString("es-MX");
  openModal("layModal");
};

window.saveLay = async function () {
  const rawRows = [...document.querySelectorAll("#layItemsList .lay-item-row")].map((r) => ({ name: r.querySelector(".lay-item-name")?.value.trim() || "", price: Number(r.querySelector(".lay-item-price")?.value || 0) }));
  const validArticles = rawRows.filter((it) => it.name);
  const total = Number(lTotal.value) || validArticles.reduce((s, x) => s + x.price, 0);
  const name = lName.value.trim();
  const paid = Number(lDeposit.value) || 0;
  const days = total > 900 ? 30 : 15;
  if (!name || !validArticles.length || !(total > 0) || paid < 0 || paid > total) return alert("Completa nombre, artículo, precio y revisa el anticipo.");
  const summaryItem = validArticles.map((a) => (a.price > 0 ? `${a.name} (${money(a.price)})` : a.name)).join(", ");
  const now = Date.now();
  const due = new Date(now); due.setDate(due.getDate() + days);
  const customer = { name, phone: lPhone.value.trim(), town: lTown.value.trim(), notes: "" };
  const entry = {
    id: uid(), clientId: null, customer, item: summaryItem, articles: validArticles, total, paid,
    days, due: due.toISOString().slice(0, 10), done: false, date: now,
    payments: paid ? [{ amount: paid, method: "Anticipo", date: now }] : []
  };
  closeModal("layModal");
  db = await saveLayawayRecord(currentSession, entry);
  if (paid > 0) {
    db = await saveMoveRecord(currentSession, {
      id: uid(), clientId: null, clientName: customer.name, clientPhone: customer.phone, clientTown: customer.town,
      clientNotes: "", type: "layaway_payment", amount: paid, note: "Anticipo de apartado: " + summaryItem, method: "Anticipo", date: now
    });
  }
  renderAll();
};

window.openTicket = function (moveId) {
  const m = db.moves.find((x) => x.id === moveId);
  if (!m) return;
  const info = moveClientInfo(m);
  document.getElementById("ticketBody").innerHTML = `
    <div class="ticket-paper">
      <div class="ticket-top">
        <img src="assets/logo-nc.jpg" alt="NC Saldos y Segunda" class="ticket-logo">
        <b>NC · SALDOS Y SEGUNDA</b>
        <span class="muted">Folio: #${esc(m.id.toUpperCase())} · ${dt(m.date)}</span>
      </div>
      <div class="ticket-row"><span>Cliente</span><b>${esc(info.name)}</b></div>
      <div class="ticket-row"><span>Teléfono</span><span>${esc(info.phone)}</span></div>
      <div class="ticket-row"><span>Localidad</span><span>${esc(info.town)}</span></div>
      <div class="ticket-row"><span>Concepto</span><span>${esc(m.note || "Sin nota")}</span></div>
      <div class="ticket-total"><span>Importe</span><span class="${m.type === "credit" ? "amount-pos" : "amount-neg"}">${m.type === "credit" ? "+" : "−"}${money(m.amount)}</span></div>
    </div>
  `;
  openModal("ticketModal");
};

window.toggleAccordion = function (btn) {
  const item = btn.closest(".accordion-item");
  if (item) item.classList.toggle("open");
};

function renderHome() {
  const creditMoves = [...db.moves].filter((x) => x.type === "credit").sort((x, y) => y.date - x.date);
  if (!creditMoves.length) {
    homeCredits.innerHTML = '<p class="muted">Sin créditos recientes.</p>';
  } else {
    const grouped = new Map();
    creditMoves.forEach((m) => {
      const info = moveClientInfo(m);
      const key = m.clientId || `name:${info.name.toLowerCase()}`;
      if (!grouped.has(key)) grouped.set(key, { key, info, items: [], total: 0 });
      const entry = grouped.get(key);
      entry.items.push(m);
      entry.total += Number(m.amount) || 0;
    });
    homeCredits.innerHTML = [...grouped.values()].map((entry, idx) => `
      <div class="accordion-item ${idx === 0 ? "open" : ""}">
        <button type="button" class="accordion-trigger" onclick="toggleAccordion(this)">
          <div class="accordion-title-wrap"><span class="accordion-title">${esc(entry.info.name)}</span><span class="accordion-meta">${entry.items.length} créditos · ${esc(entry.info.town)}</span></div>
          <div class="accordion-right"><span class="amount-pos">+${money(entry.total)}</span><span class="material-symbols-rounded accordion-chevron">expand_more</span></div>
        </button>
        <div class="accordion-panel">${entry.items.map((m) => `<div class="activity"><div class="row"><b>${esc(m.note || "Crédito")}</b><b class="amount-pos">+${money(m.amount)}</b></div><div class="move-footer"><span class="muted">${dt(m.date)}</span><button class="action-btn secondary small" onclick="openTicket('${m.id}')">Ver ticket</button></div></div>`).join("")}</div>
      </div>
    `).join("");
  }

  homeLayaways.innerHTML = [...db.layaways].filter((x) => !x.done).sort((x, y) => y.date - x.date).slice(0, 4).map((x) => {
    const cust = layCustomer(x);
    return `<div class="activity"><div class="row"><b>${esc(x.item)}</b><b>${money(x.total)}</b></div><div class="muted">${esc(cust.name)} · ${dt(x.date)}</div></div>`;
  }).join("") || '<p class="muted">Sin apartados recientes.</p>';
}

function renderAll() {
  const credits = db.clients.filter((c) => (c.kind || "credit") === "credit");
  const debt = credits.reduce((s, c) => s + Math.max(0, balance(c.id)), 0);
  sDebt.textContent = money(debt);
  sPaid.textContent = money(paidTotal());
  sCredit.textContent = credits.length;
  sLay.textContent = db.layaways.filter((x) => !x.done).length;
  renderHome();
  renderPeople("credit");
  renderLayaways();
  if (currentViewId === "profile") {
    if (activeLayawayKey) renderLayawayProfile();
    else if (activePerson) renderProfile();
  }
}

window.exportData = function () {
  const a = document.createElement("a");
  const u = URL.createObjectURL(new Blob([JSON.stringify(db, null, 2)], { type: "application/json" }));
  a.href = u; a.download = "respaldo_nc_saldos_y_segunda.json"; a.click(); URL.revokeObjectURL(u);
};

window.logoutSession = async function () {
  if (unsubscribeStore) unsubscribeStore();
  await performLogout();
  window.location.replace("login.html");
};

async function startSession(session) {
  if (unsubscribeStore) unsubscribeStore();
  currentSession = session;
  document.getElementById("appShell").classList.remove("hidden");
  renderAll();
  unsubscribeStore = await subscribeStore(session, (nextState) => { db = nextState; renderAll(); }, (mode, text) => {
    setStatusBadge(mode, `${session.mode === "google" ? session.label + " · " : "Local · "}${text}`);
  });
}

onAuthStateChanged(auth, (user) => {
  if (user) return startSession({ mode: "google", id: user.uid, label: user.displayName || user.email || "Cuenta Google", email: user.email || "" });
  const localSess = getSavedLocalSession();
  if (localSess) return startSession(localSess);
  window.location.replace("login.html");
});
