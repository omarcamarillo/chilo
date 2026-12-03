import {
  doc, getDoc, setDoc, collection, getDocs, deleteDoc, onSnapshot
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";
import { firestore } from "./firebase-config.js";

localStorage.removeItem("control_credito_v3");

export function emptyState() {
  return { clients: [], moves: [], layaways: [] };
}

export function normalizeState(raw) {
  if (!raw || typeof raw !== "object") return emptyState();
  return {
    clients: Array.isArray(raw.clients) ? raw.clients : [],
    moves: Array.isArray(raw.moves) ? raw.moves : [],
    layaways: Array.isArray(raw.layaways) ? raw.layaways.filter((x) => !x.done) : []
  };
}

function localFallbackKey(session) {
  return session ? `nc_saldos_data_local_${session.id}` : null;
}

export function readLocalFallback(session) {
  const k = localFallbackKey(session);
  if (!k) return emptyState();
  try { return normalizeState(JSON.parse(localStorage.getItem(k))); } catch { return emptyState(); }
}

export function writeLocalFallback(session, state) {
  const k = localFallbackKey(session);
  if (!k) return;
  localStorage.setItem(k, JSON.stringify(normalizeState(state)));
}

function storeDocRef(uid) {
  return doc(firestore, "tiendas", uid);
}

function subColRef(uid, colName) {
  return collection(firestore, "tiendas", uid, colName);
}

async function readAllFromFirestore(uid) {
  const [cliSnap, movSnap, laySnap] = await Promise.all([
    getDocs(subColRef(uid, "clientes")),
    getDocs(subColRef(uid, "movimientos")),
    getDocs(subColRef(uid, "apartados"))
  ]);
  return {
    clients: cliSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    moves: movSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    layaways: laySnap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => !x.done)
  };
}

export async function subscribeStore(session, onData, onStatus) {
  if (!session) return () => {};
  if (session.mode === "local") {
    onStatus?.("local", "Modo local");
    onData(readLocalFallback(session));
    return () => {};
  }

  const uid = session.id;
  onStatus?.("syncing", "Conectando Firestore...");

  try {
    const rootSnap = await getDoc(storeDocRef(uid));
    if (!rootSnap.exists()) {
      await setDoc(storeDocRef(uid), { ownerUid: uid, ownerEmail: session.email || "", updatedAt: Date.now() });
    }
  } catch (err) {
    console.error("Error inicializando documento en Firestore:", err);
    onStatus?.("error", "Error Firestore");
  }

  let latestClients = [];
  let latestMoves = [];
  let latestLayaways = [];

  const emitCombined = () => {
    onStatus?.("cloud", "Firestore sincronizado");
    onData(normalizeState({ clients: latestClients, moves: latestMoves, layaways: latestLayaways }));
  };

  const unsubCli = onSnapshot(subColRef(uid, "clientes"), (snap) => {
    latestClients = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    emitCombined();
  }, (err) => {
    console.error("Error clientes Firestore:", err);
    onStatus?.("error", "Sin permiso Firestore");
  });

  const unsubMov = onSnapshot(subColRef(uid, "movimientos"), (snap) => {
    latestMoves = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    emitCombined();
  });

  const unsubLay = onSnapshot(subColRef(uid, "apartados"), (snap) => {
    latestLayaways = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((x) => !x.done);
    emitCombined();
  });

  readAllFromFirestore(uid).then(emitCombined).catch(() => {});

  return () => { unsubCli(); unsubMov(); unsubLay(); };
}

export async function saveClientRecord(session, client) {
  if (!session) throw new Error("No hay sesión activa.");
  if (session.mode === "local") {
    const cur = readLocalFallback(session);
    const idx = cur.clients.findIndex((c) => c.id === client.id);
    if (idx >= 0) cur.clients[idx] = client; else cur.clients.push(client);
    writeLocalFallback(session, cur);
    return cur;
  }
  await setDoc(doc(firestore, "tiendas", session.id, "clientes", client.id), { ...client, updatedAt: Date.now() }, { merge: true });
  return readAllFromFirestore(session.id);
}

export async function deleteClientRecord(session, clientId, relatedMoveIds = []) {
  if (!session) throw new Error("No hay sesión activa.");
  if (session.mode === "local") {
    const cur = readLocalFallback(session);
    cur.clients = cur.clients.filter((c) => c.id !== clientId);
    cur.moves = cur.moves.filter((m) => m.clientId !== clientId);
    writeLocalFallback(session, cur);
    return cur;
  }
  await Promise.all([
    deleteDoc(doc(firestore, "tiendas", session.id, "clientes", clientId)),
    ...relatedMoveIds.map((moveId) => deleteDoc(doc(firestore, "tiendas", session.id, "movimientos", moveId)))
  ]);
  return readAllFromFirestore(session.id);
}

export async function saveMoveRecord(session, move) {
  if (!session) throw new Error("No hay sesión activa.");
  if (session.mode === "local") {
    const cur = readLocalFallback(session);
    cur.moves.push(move);
    writeLocalFallback(session, cur);
    return cur;
  }
  await setDoc(doc(firestore, "tiendas", session.id, "movimientos", move.id), { ...move, updatedAt: Date.now() });
  return readAllFromFirestore(session.id);
}

export async function saveLayawayRecord(session, layaway) {
  if (!session) throw new Error("No hay sesión activa.");
  if (session.mode === "local") {
    const cur = readLocalFallback(session);
    const idx = cur.layaways.findIndex((x) => x.id === layaway.id);
    if (idx >= 0) cur.layaways[idx] = layaway; else cur.layaways.push(layaway);
    cur.layaways = cur.layaways.filter((x) => !x.done);
    writeLocalFallback(session, cur);
    return cur;
  }
  await setDoc(doc(firestore, "tiendas", session.id, "apartados", layaway.id), { ...layaway, updatedAt: Date.now() }, { merge: true });
  return readAllFromFirestore(session.id);
}

export async function deleteLayawayRecords(session, layawayIds = []) {
  if (!session) throw new Error("No hay sesión activa.");
  if (session.mode === "local") {
    const cur = readLocalFallback(session);
    const idSet = new Set(layawayIds);
    cur.layaways = cur.layaways.filter((x) => !idSet.has(x.id));
    writeLocalFallback(session, cur);
    return cur;
  }
  await Promise.all(layawayIds.map((id) => deleteDoc(doc(firestore, "tiendas", session.id, "apartados", id))));
  return readAllFromFirestore(session.id);
}
