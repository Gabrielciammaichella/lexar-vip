require("dotenv").config();
const express = require("express");
const session = require("express-session");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const vm = require("node:vm");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "storage");
const DB_FILE = path.join(DATA_DIR, "db.json");
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || "admin@lexar.local").trim().toLowerCase();
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || "change-this-password");
const SESSION_SECRET = process.env.SESSION_SECRET || "local-development-secret-change-me";
const COOKIE_SECURE = process.env.COOKIE_SECURE === "true";

if (process.env.NODE_ENV === "production" && (!process.env.SESSION_SECRET || !process.env.ADMIN_PASSWORD || !COOKIE_SECURE)) {
  throw new Error("En producción configurá SESSION_SECRET, ADMIN_PASSWORD y COOKIE_SECURE=true.");
}
if (!process.env.ADMIN_PASSWORD) console.warn("[aviso] Falta ADMIN_PASSWORD en .env: se usa la contraseña de ejemplo.");
if (ADMIN_PASSWORD === "change-this-password") console.warn("[aviso] Estás usando la contraseña de ejemplo. Cambiala en .env.");
if (ADMIN_PASSWORD.length < 10) console.warn("[aviso] ADMIN_PASSWORD tiene menos de 10 caracteres.");
if (process.env.NODE_ENV === "production" && !COOKIE_SECURE) console.warn("[aviso] production + COOKIE_SECURE=false: la cookie viaja por HTTP.");
console.log(`Panel de admin habilitado para: ${ADMIN_EMAIL}`);
fs.mkdirSync(DATA_DIR, { recursive: true });

function readDb() {
  if (!fs.existsSync(DB_FILE)) {
    const catalogContext = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(ROOT, "data/alquileres.js"), "utf8"), catalogContext);
    const catalog = catalogContext.window;
    const seed = {
      users: [],
      deposits: [],
      withdrawals: [],
      adjustments: [],
      purchases: [],
      referrals: [],
      rentals: catalog.ALQUILERES.map(a => ({
        id: a.id, nombre: a.nombre, aporteCents: Math.round(a.aporte * 100),
        dias: a.dias, rentaDiariaCents: Math.round(a.rentaDiaria * 100), stock: a.stock, activo: true
      }))
    };
    writeDb(seed);
    return seed;
  }
  return JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
}
function writeDb(db) {
  const temp = DB_FILE + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(db, null, 2), "utf8");
  fs.renameSync(temp, DB_FILE);
}
let db = readDb();
const catalogContext = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "data/alquileres.js"), "utf8"), catalogContext);
let catalogUpdated = false;
for (const rental of catalogContext.window.ALQUILERES) {
  const existing = db.rentals.find(item => item.id === rental.id);
  if (existing) {
    // Actualiza solo las tarifas anteriores de estos equipos. Los ciclos ya comprados conservan sus valores.
    const anteriores = {
      "gpu-4060ti-alquiler1": [[3950000, 900000], [2150000, 190000]],
      "gpu-4070-n3": [[6850000, 1300000], [4800000, 438800]],
      "ram-64-n2": [[12000000, 2500000]]
    };
    const versiones = anteriores[rental.id] || [];
    if (versiones.some(([aporte, renta]) => existing.aporteCents === aporte && existing.rentaDiariaCents === renta)) {
      existing.aporteCents = Math.round(rental.aporte * 100);
      existing.rentaDiariaCents = Math.round(rental.rentaDiaria * 100);
      catalogUpdated = true;
    }
    continue;
  }
  db.rentals.push({
    id: rental.id, nombre: rental.nombre, aporteCents: Math.round(rental.aporte * 100),
    dias: rental.dias, rentaDiariaCents: Math.round(rental.rentaDiaria * 100), stock: rental.stock, activo: true
  });
  catalogUpdated = true;
}
if (catalogUpdated) writeDb(db);
for (const user of db.users) { user.nombre ||= "Usuario"; user.apellido ||= ""; }
if (!Array.isArray(db.referrals)) { db.referrals = []; writeDb(db); }
const BONO_PCT = 0.05;
const BONO_TOPE_CENTS = 0;
const BONO_MIN_ALQUILER_CENTS = 0;
const BONO_VENTANA_MS = 72 * 3600 * 1000;
function calcularBonoCents(montoCents) {
  if (!Number.isSafeInteger(montoCents) || montoCents < BONO_MIN_ALQUILER_CENTS) return 0;
  const bono = Math.round(montoCents * BONO_PCT);
  return BONO_TOPE_CENTS > 0 ? Math.min(bono, BONO_TOPE_CENTS) : bono;
}
const byCode = value => db.users.find(u => u.code === String(value || "").trim().toUpperCase());
const persist = () => writeDb(db);
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const cents = n => Math.round(Number(n));
const safeUser = u => ({ id: u.id, nombre: u.nombre || "", apellido: u.apellido || "", nombreCompleto: [u.nombre, u.apellido].filter(Boolean).join(" "), email: u.email, code: u.code, saldoCents: u.saldoCents, createdAt: u.createdAt || null });
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const digest = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${digest}`;
}
function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith("scrypt:")) return false;
  const [, salt, expectedHex] = stored.split(":");
  const expected = Buffer.from(expectedHex, "hex");
  const actual = crypto.scryptSync(password, salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
const fail = (res, status, error) => res.status(status).json({ error });
const byId = (list, value) => list.find(item => item.id === value);
const destinoSeguro = raw => {
  const v = String(raw || "");
  return v.startsWith("/") && !v.startsWith("//") ? v : null;
};

app.disable("x-powered-by");
if (process.env.NODE_ENV === "production") app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(session({
  name: "lexar.sid", secret: SESSION_SECRET, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: COOKIE_SECURE, maxAge: 8 * 60 * 60 * 1000 }
}));

function requireAuth(req, res, next) {
  if (!req.session.userId) return fail(res, 403, "Inicia sesión para continuar");
  next();
}
function requireAdmin(req, res, next) {
  if (!req.session.admin) return fail(res, 403, "Se requiere una sesión de administrador");
  next();
}
function getUser(req) { return byId(db.users, req.session.userId); }

app.post("/api/auth/ingresar", (req, res) => {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const nextPath = destinoSeguro(req.body?.next);

  if (email === ADMIN_EMAIL && password === ADMIN_PASSWORD) {
    req.session.regenerate(err => {
      if (err) return fail(res, 500, "No se pudo iniciar la sesión");
      req.session.admin = true;
      req.session.userId = null;
      return res.json({ ok: true, admin: true, redirect: nextPath || "/admin.html" });
    });
    return;
  }
  const user = db.users.find(u => u.email === email);
  if (!user || !verifyPassword(password, user.password)) return fail(res, 401, "Usuario o contraseña incorrectos");
  req.session.regenerate(err => {
    if (err) return fail(res, 500, "No se pudo iniciar la sesión");
    req.session.userId = user.id;
    req.session.admin = false;
    const destino = nextPath && !nextPath.startsWith("/admin") ? nextPath : "/index.html";
    res.json({ ok: true, admin: false, redirect: destino });
  });
});
app.post("/api/auth/registrar", (req, res) => {
  const nombre = String(req.body?.nombre || "").trim().replace(/\s+/g, " ");
  const apellido = String(req.body?.apellido || "").trim().replace(/\s+/g, " ");
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = String(req.body?.password || "");
  const ref = String(req.body?.ref || "").trim().toUpperCase();
  if (nombre.length < 2 || nombre.length > 80) return fail(res, 400, "Ingresa un nombre válido");
  if (apellido.length < 2 || apellido.length > 80) return fail(res, 400, "Ingresa un apellido válido");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return fail(res, 400, "Email inválido");
  if (password.length < 10 || password.length > 200) return fail(res, 400, "La contraseña debe tener al menos 10 caracteres");
  if (email === ADMIN_EMAIL || db.users.some(u => u.email.toLowerCase() === email)) return fail(res, 409, "Ese email ya está registrado");
  const referrer = ref ? byCode(ref) : null;
  const user = { id: id(), nombre, apellido, email, referredBy: referrer ? referrer.id : null, refAt: referrer ? now() : null, code: "LX" + crypto.randomBytes(4).toString("hex").toUpperCase(), password: hashPassword(password), saldoCents: 0, createdAt: now() };
  db.users.push(user);
  if (referrer) {
    db.referrals.unshift({
      id: id(), referrerId: referrer.id, referredId: user.id, codigo: referrer.code,
      estado: "REGISTRADO", montoAlquilerCents: null, bonoCents: 0,
      createdAt: now(), acreditadoAt: null, revertidoAt: null
    });
  }
  persist();
  req.session.regenerate(err => {
    if (err) return fail(res, 500, "No se pudo iniciar la sesión");
    req.session.userId = user.id; req.session.admin = false;
    res.status(201).json({ ok: true, admin: false, redirect: "/index.html", usuario: safeUser(user) });
  });
});
app.get("/api/auth/salir", (req, res) => req.session.destroy(() => res.redirect("/ingresar.html")));
app.get("/api/sesion", (req, res) => res.json({ admin: !!req.session.admin, autenticado: !!(req.session.admin || req.session.userId) }));
app.get("/api/me", requireAuth, (req, res) => {
  const user = getUser(req);
  if (!user) return fail(res, 401, "La cuenta ya no existe");
  devengar();
  res.json(safeUser(user));
});
app.get("/api/actividad", requireAuth, (req, res) => {
  const user = getUser(req);
  if (!user) return fail(res, 401, "Usuario no encontrado");
  devengar();
  const items = [
    ...db.deposits.filter(x => x.userId === user.id).map(x => ({ id: x.id, tipo: "Depósito", estado: x.estado, montoCents: x.montoCents, createdAt: x.createdAt })),
    ...db.withdrawals.filter(x => x.userId === user.id).map(x => ({ id: x.id, tipo: "Retiro", estado: x.estado, montoCents: x.montoCents, createdAt: x.createdAt })),
    ...db.purchases.filter(x => x.userId === user.id).map(x => ({ id: x.id, tipo: "Alquiler", estado: x.estado, montoCents: x.montoCents, createdAt: x.createdAt })),
    ...db.adjustments.filter(x => x.userId === user.id).map(x => ({ id: x.id, tipo: x.tipo === "CREDIT" ? "Acreditación" : "Débito", estado: "COMPLETADO", montoCents: x.montoCents, createdAt: x.createdAt }))
  ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 100);
  res.json(items);
});
app.get("/api/mis-depositos", requireAuth, (req, res) => {
  const user = getUser(req);
  if (!user) return fail(res, 401, "Usuario no encontrado");
  const deposits = db.deposits.filter(d => d.userId === user.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(deposits
    .map(d => ({ id: d.id, montoCents: d.montoCents, metodo: d.metodo, referencia: d.referencia || "", estado: d.estado, createdAt: d.createdAt, resolvedAt: d.resolvedAt || null, motivo: d.motivo || null })));
});
app.get("/api/mis-ciclos", requireAuth, (req, res) => {
  const user = getUser(req);
  if (!user) return fail(res, 401, "Usuario no encontrado");
  devengar();
  res.json(db.purchases.filter(p => p.userId === user.id).map(p => ({
    id: p.id, alquilerId: p.alquilerId, nombre: p.nombre || p.alquilerId, estado: p.estado,
    montoCents: p.montoCents, rentaDiariaCents: p.rentaDiariaCents || 0,
    dias: p.dias || 100, diasPagados: p.diasPagados || 0,
    inicioAt: p.inicioAt || p.createdAt, ultimoPagoAt: p.ultimoPagoAt || null,
    capitalDevuelto: !!p.capitalDevuelto
  })));
});

app.get("/api/admin/depositos", requireAdmin, (req, res) => {
  const estado = String(req.query.estado || "PENDING");
  res.json(db.deposits.filter(d => d.estado === estado).map(d => ({ ...d, usuario: safeUser(byId(db.users, d.userId) || {}) })));
});
app.get("/api/admin/resumen", requireAdmin, (_req, res) => {
  res.json({ usuariosRegistrados: db.users.length });
});
app.get("/api/admin/usuarios", requireAdmin, (_req, res) => {
  const usuarios = db.users.map(user => ({
    nombre: [user.nombre, user.apellido].filter(Boolean).join(" ").trim() || "Usuario",
    email: user.email,
    codigoReferido: user.referredBy ? (byId(db.users, user.referredBy)?.code || "Código no disponible") : "Sin referido"
  })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  res.json(usuarios);
});
app.get("/api/admin/retiros", requireAdmin, (req, res) => {
  const estado = String(req.query.estado || "PENDING");
  res.json(db.withdrawals.filter(w => w.estado === estado).map(w => ({ ...w, usuario: safeUser(byId(db.users, w.userId) || {}) })));
});
app.post("/api/admin/depositos/:id/aprobar", requireAdmin, (req, res) => {
  const d = byId(db.deposits, req.params.id);
  if (!d || d.estado !== "PENDING") return fail(res, 404, "Depósito pendiente no encontrado");
  const user = byId(db.users, d.userId);
  if (!user) return fail(res, 404, "Usuario no encontrado");
  d.estado = "APPROVED"; d.resolvedAt = now(); d.resolvedBy = ADMIN_EMAIL;
  user.saldoCents += d.montoCents;
  persist(); res.json({ ok: true, saldoCents: user.saldoCents });
});
app.post("/api/admin/depositos/:id/rechazar", requireAdmin, (req, res) => {
  const d = byId(db.deposits, req.params.id);
  const motivo = String(req.body?.motivo || "").trim();
  if (!d || d.estado !== "PENDING") return fail(res, 404, "Depósito pendiente no encontrado");
  if (!motivo) return fail(res, 400, "El motivo es obligatorio");
  d.estado = "REJECTED"; d.motivo = motivo; d.resolvedAt = now(); persist(); res.json({ ok: true });
});
app.post("/api/admin/retiros/:id/aprobar", requireAdmin, (req, res) => {
  const w = byId(db.withdrawals, req.params.id);
  if (!w || w.estado !== "PENDING") return fail(res, 404, "Retiro pendiente no encontrado");
  w.estado = "PAID"; w.resolvedAt = now(); w.resolvedBy = ADMIN_EMAIL;
  persist(); res.json({ ok: true });
});
app.post("/api/admin/retiros/:id/rechazar", requireAdmin, (req, res) => {
  const w = byId(db.withdrawals, req.params.id);
  const motivo = String(req.body?.motivo || "").trim();
  if (!w || w.estado !== "PENDING") return fail(res, 404, "Retiro pendiente no encontrado");
  if (!motivo) return fail(res, 400, "El motivo es obligatorio");
  const user = byId(db.users, w.userId);
  if (!user) return fail(res, 404, "Usuario no encontrado");
  w.estado = "REJECTED"; w.motivo = motivo; w.resolvedAt = now();
  user.saldoCents += w.montoCents;
  persist(); res.json({ ok: true, saldoCents: user.saldoCents });
});
app.get("/api/admin/ciclos", requireAdmin, (_req, res) => {
  res.json(db.purchases.map(p => ({ ...p, usuario: safeUser(byId(db.users, p.userId) || {}) })));
});
app.post("/api/admin/ciclos/:id/adelantar", requireAdmin, (req, res) => {
  const p = byId(db.purchases, req.params.id);
  if (!p) return fail(res, 404, "Ciclo no encontrado");
  p.inicioAt = new Date(new Date(p.inicioAt || p.createdAt).getTime() - 86400000).toISOString();
  persist();
  devengar();
  const user = byId(db.users, p.userId);
  res.json({ ok: true, diasPagados: p.diasPagados || 0, estado: p.estado, saldoCents: user ? user.saldoCents : null });
});
app.get("/api/admin/alquileres", requireAdmin, (_req, res) => res.json(db.rentals));
app.patch("/api/admin/alquileres/:id", requireAdmin, (req, res) => {
  const rental = byId(db.rentals, req.params.id);
  if (!rental) return fail(res, 404, "Alquiler no encontrado");
  if (typeof req.body?.activo !== "boolean") return fail(res, 400, "activo debe ser booleano");
  rental.activo = req.body.activo; persist(); res.json(rental);
});
app.post("/api/admin/ajustes", requireAdmin, (req, res) => {
  const identificador = String(req.body?.identificador || "").trim().toLowerCase();
  const monto = Number(req.body?.monto);
  const motivo = String(req.body?.motivo || "").trim();
  const tipo = req.body?.tipo;
  const user = db.users.find(u => u.email.toLowerCase() === identificador || u.code.toLowerCase() === identificador);
  if (!user) return fail(res, 404, "No se encontró el usuario");
  if (!Number.isFinite(monto) || monto <= 0 || monto > 100000000) return fail(res, 400, "Monto inválido");
  if (!motivo || motivo.length > 500) return fail(res, 400, "El motivo es obligatorio (máximo 500 caracteres)");
  if (!["CREDIT", "DEBIT"].includes(tipo)) return fail(res, 400, "Tipo de ajuste inválido");
  const montoCents = Math.round(monto * 100);
  if (tipo === "DEBIT" && user.saldoCents < montoCents) return fail(res, 409, "Saldo insuficiente");
  user.saldoCents += tipo === "CREDIT" ? montoCents : -montoCents;
  const adjustment = { id: id(), userId: user.id, montoCents, tipo, motivo, operador: ADMIN_EMAIL, createdAt: now() };
  db.adjustments.unshift(adjustment); persist(); res.status(201).json({ ok: true, ajuste: adjustment, saldoCents: user.saldoCents });
});

app.post("/api/depositos", requireAuth, (req, res) => {
  const user = getUser(req); if (!user) return fail(res, 401, "Usuario no encontrado");
  const montoCents = Math.round(Number(req.body?.monto) * 100);
  const metodo = String(req.body?.metodo || "").trim();
  if (!Number.isSafeInteger(montoCents) || montoCents < 10000 || montoCents > 10000000000) return fail(res, 400, "Monto inválido");
  if (!metodo || metodo.length > 60) return fail(res, 400, "Método inválido");
  const deposit = { id: id(), userId: user.id, montoCents, metodo, referencia: String(req.body?.referencia || "").slice(0, 120), comprobante: null, estado: "PENDING", createdAt: now() };
  db.deposits.unshift(deposit); persist(); res.status(201).json(deposit);
});
const horarioRetiros = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Argentina/Buenos_Aires", weekday: "short", hour: "2-digit", hourCycle: "h23"
});
function retirosEnHorario(fecha = new Date()) {
  const partes = Object.fromEntries(horarioRetiros.formatToParts(fecha).map(p => [p.type, p.value]));
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].includes(partes.weekday) && Number(partes.hour) >= 8 && Number(partes.hour) < 18;
}
app.get("/api/horario-retiros", (_req, res) => {
  res.set("Cache-Control", "no-store").json({ habilitado: retirosEnHorario() });
});
app.post("/api/retiros", requireAuth, (req, res) => {
  const user = getUser(req); if (!user) return fail(res, 401, "Usuario no encontrado");
  if (!retirosEnHorario()) return fail(res, 403, "Retiros habilitados de lunes a sábados de 08:00 a 18:00 (hora Argentina).");
  const montoCents = Math.round(Number(req.body?.monto) * 100);
  const cbu = String(req.body?.cbu || "").trim(); const titular = String(req.body?.titular || "").trim();
  if (!Number.isSafeInteger(montoCents) || montoCents < 10000) return fail(res, 400, "Monto inválido");
  if (!/^\d{22}$/.test(cbu) || !titular || titular.length > 100) return fail(res, 400, "CBU o titular inválido");
  if (user.saldoCents < montoCents) return fail(res, 409, "Saldo insuficiente");
  const feeCents = Math.round(montoCents * 0.105);
  const withdrawal = { id: id(), userId: user.id, montoCents, feeCents, netoCents: montoCents - feeCents, cbu, titular, estado: "PENDING", createdAt: now() };
  user.saldoCents -= montoCents; db.withdrawals.unshift(withdrawal); persist(); res.status(201).json({ ...withdrawal, saldoCents: user.saldoCents });
});
app.post("/api/compras", requireAuth, (req, res) => {
  const user = getUser(req); const rental = byId(db.rentals, String(req.body?.alquilerId || ""));
  if (!user) return fail(res, 401, "Usuario no encontrado");
  if (!rental || !rental.activo || rental.stock < 1) return fail(res, 404, "Alquiler sin disponibilidad");
  if (user.saldoCents < rental.aporteCents) return fail(res, 409, "Saldo insuficiente");
  user.saldoCents -= rental.aporteCents; rental.stock -= 1;
  const purchase = {
    id: id(), userId: user.id, alquilerId: rental.id, nombre: rental.nombre,
    montoCents: rental.aporteCents, rentaDiariaCents: rental.rentaDiariaCents,
    dias: rental.dias, diasPagados: 0, inicioAt: now(), ultimoPagoAt: null,
    estado: "ACTIVE", createdAt: now()
  };
  const primeraCompra = !db.purchases.some(p => p.userId === user.id);
  db.purchases.unshift(purchase);
  const bonoCents = calcularBonoCents(purchase.montoCents);
  if (primeraCompra && user.referredBy && bonoCents > 0) {
    const referido = db.referrals.find(r => r.referredId === user.id && r.estado === "REGISTRADO");
    const referrer = referido ? byId(db.users, referido.referrerId) : null;
    if (referido && referrer) {
      referrer.saldoCents += bonoCents;
      referido.estado = "ACREDITADO";
      referido.montoAlquilerCents = purchase.montoCents;
      referido.bonoCents = bonoCents;
      referido.acreditadoAt = now();
      db.adjustments.unshift({
        id: id(), userId: referrer.id, montoCents: bonoCents, tipo: "CREDIT",
        motivo: "Bono por activación de invitado · " + (purchase.nombre || purchase.alquilerId),
        ref: referido.id, createdAt: now()
      });
    }
  }
  persist(); res.status(201).json({ compra: purchase, saldoCents: user.saldoCents });
});

app.get("/api/referidos", requireAuth, (req, res) => {
  const user = getUser(req);
  if (!user) return fail(res, 401, "Usuario no encontrado");
  const items = db.referrals.filter(r => r.referrerId === user.id);
  res.json({
    codigo: user.code, bonoPct: BONO_PCT, paqueteInicialCents: db.rentals.find(x => x.id === "gpu-4060ti-alquiler1")?.aporteCents || 2150000, topeCents: BONO_TOPE_CENTS, minAlquilerCents: BONO_MIN_ALQUILER_CENTS,
    stats: {
      registrados: items.length,
      activados: items.filter(r => r.estado !== "REGISTRADO").length,
      bonoCents: items.reduce((a, r) => a + (r.estado === "ACREDITADO" ? r.bonoCents : 0), 0)
    },
    items: items.slice(0, 50).map(r => {
      const u = byId(db.users, r.referredId);
      return {
        id: r.id,
        nombre: u ? [u.nombre, u.apellido].filter(Boolean).map(p => String(p || "").trim()).filter(Boolean).join(" ") || "Usuario" : "Usuario no disponible",
        estado: r.estado, bonoCents: r.bonoCents || 0, createdAt: r.createdAt,
        acreditadoAt: r.acreditadoAt || null,
        revertible: r.estado === "ACREDITADO" && !!r.acreditadoAt && Date.now() - new Date(r.acreditadoAt).getTime() < BONO_VENTANA_MS
      };
    })
  });
});
app.post("/api/admin/referidos/:id/revertir", requireAdmin, (req, res) => {
  const r = byId(db.referrals, req.params.id);
  if (!r || r.estado !== "ACREDITADO") return fail(res, 404, "Bono acreditado no encontrado");
  const referrer = byId(db.users, r.referrerId);
  if (!referrer) return fail(res, 404, "Usuario no encontrado");
  referrer.saldoCents -= r.bonoCents;
  r.estado = "REVERTIDO"; r.revertidoAt = now();
  db.adjustments.unshift({
    id: id(), userId: referrer.id, montoCents: r.bonoCents, tipo: "DEBIT",
    motivo: "Reversión de bono por activación", ref: r.id, createdAt: now()
  });
  persist();
  res.json({ ok: true, saldoCents: referrer.saldoCents });
});

// ---- devengamiento diario de ciclos ----
const DIA_MS = 86400000;

function devengar() {
  let cambio = false;
  const ahora = Date.now();
  for (const p of db.purchases) {
    if (p.estado !== "ACTIVE" && p.estado !== "FINISHED") continue;
    if (!Number.isSafeInteger(p.rentaDiariaCents) || !Number.isSafeInteger(p.dias) || p.dias <= 0) {
      const rental = byId(db.rentals, p.alquilerId);
      if (rental) {
        p.rentaDiariaCents = Number.isSafeInteger(p.rentaDiariaCents) && p.rentaDiariaCents >= 0 ? p.rentaDiariaCents : rental.rentaDiariaCents;
        p.dias = Number.isSafeInteger(p.dias) && p.dias > 0 ? p.dias : rental.dias;
        p.nombre = p.nombre || rental.nombre;
        cambio = true;
      }
    }
    const tope = p.dias || 100;
    const rentaDiariaCents = Number.isSafeInteger(p.rentaDiariaCents) && p.rentaDiariaCents >= 0 ? p.rentaDiariaCents : 0;
    if (!Number.isSafeInteger(p.dias) || tope <= 0) continue;
    if (!p.inicioAt && p.createdAt) { p.inicioAt = p.createdAt; cambio = true; }
    const inicioMs = new Date(p.inicioAt).getTime();
    if (!Number.isFinite(inicioMs)) continue;

    const pagados = Number.isSafeInteger(p.diasPagados) && p.diasPagados >= 0 ? p.diasPagados : 0;
    const transcurridos = Math.max(0, Math.floor((ahora - inicioMs) / DIA_MS));
    const deberia = Math.min(transcurridos, tope);
    const user = byId(db.users, p.userId);
    if (!user) continue;

    if (deberia > pagados) {
      const dias = deberia - pagados;
      const monto = rentaDiariaCents * dias;
      if (!Number.isSafeInteger(monto) || !Number.isSafeInteger(user.saldoCents + monto)) continue;
      user.saldoCents += monto;
      p.diasPagados = deberia;
      p.ultimoPagoAt = now();
      db.adjustments.unshift({
        id: id(), userId: user.id, montoCents: monto, tipo: "CREDIT",
        motivo: "Rendimiento diario × " + dias + " · " + (p.nombre || p.alquilerId),
        ref: p.id, createdAt: now()
      });
      cambio = true;
    }

    if (deberia >= tope && p.estado !== "FINISHED") {
      p.estado = "FINISHED";
      cambio = true;
    }
    // Los ciclos FINISHED existentes todavía no incluían esta devolución.
    // La marca y el movimiento persistidos juntos hacen que sea idempotente.
    if (p.estado === "FINISHED" && !p.capitalDevuelto) {
      const capital = Number.isSafeInteger(p.montoCents) && p.montoCents > 0 ? p.montoCents : 0;
      if (capital > 0 && Number.isSafeInteger(user.saldoCents + capital)) {
        user.saldoCents += capital;
        db.adjustments.unshift({
          id: id(), userId: user.id, montoCents: capital, tipo: "CREDIT",
          motivo: "Devolución del valor del equipo al cierre · " + (p.nombre || p.alquilerId),
          ref: p.id + ":capital", createdAt: now()
        });
        p.capitalDevuelto = true;
        cambio = true;
      }
    }
  }
  if (cambio) persist();
}

setInterval(devengar, 60000);
devengar();

app.use((req, res, next) => {
  if (req.path === "/server.js" || req.path.startsWith("/storage/")) return res.sendStatus(404);
  next();
});

// Guarda server-side del panel: sin sesión de admin no se ve ni un byte de admin.html
app.get(["/admin", "/admin.html"], (req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
}, (req, res, next) => {
  if (req.session.admin) return next();
  res.redirect("/ingresar.html?next=" + encodeURIComponent(req.path));
});

app.use(express.static(ROOT, { extensions: ["html"], dotfiles: "ignore", index: "index.html" }));
app.use((err, _req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: "Error interno del servidor" });
});
app.listen(PORT, () => console.log(`Lexarlift disponible en http://localhost:${PORT}`));
