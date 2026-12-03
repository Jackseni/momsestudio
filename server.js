import express from 'express';
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

try { process.loadEnvFile(); } catch {}
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const { SUPABASE_URL, SUPABASE_SERVICE_KEY, ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME } = process.env;
const PORT = process.env.PORT || 3000;
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const BUCKET = 'comprobantes';
const TZ = 'America/Tegucigalpa';

if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('\n⚠  Falta SUPABASE_SERVICE_KEY en el archivo .env (Supabase > Project Settings > API Keys > service_role).\n');
  process.exit(1);
}
const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

// ---------- utilidades ----------
const httpErr = (status, message) => Object.assign(new Error(message), { status });
const db = async (p) => { const { data, error } = await p; if (error) throw httpErr(500, error.message); return data; };
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
const nowMin = () => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':'); return +p[0] * 60 + +p[1]; };
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const toHHMM = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const money = (n) => Math.round(Number(n) * 100) / 100;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s + 'T00:00:00Z'));

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const a = Buffer.from(hash, 'hex'), b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sign = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('base64url');
function makeToken(uid) {
  const body = Buffer.from(JSON.stringify({ uid, exp: Date.now() + 7 * 864e5 })).toString('base64url');
  return `${body}.${sign(body)}`;
}
function readToken(tok) {
  if (!tok) return null;
  const [body, sig] = tok.split('.');
  if (!body || !sig || sign(body) !== sig) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()); return p.exp > Date.now() ? p.uid : null; } catch { return null; }
}
const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const setSession = (res, uid) => res.setHeader('Set-Cookie', `sid=${makeToken(uid)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${7 * 86400}${res.req.secure ? '; Secure' : ''}`);
const publicUser = (u) => u && ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role });

// freno simple a intentos de login
const attempts = new Map();
function throttle(key) {
  const now = Date.now(), a = (attempts.get(key) || []).filter((t) => now - t < 15 * 60e3);
  if (a.length >= 10) throw httpErr(429, 'Demasiados intentos. Intenta de nuevo en unos minutos.');
  a.push(now); attempts.set(key, a);
}

// ---------- app ----------
const app = express();
app.set('trust proxy', 1); // Render usa un proxy HTTPS
app.use(express.json({ limit: '10mb' }));
// no-cache: el navegador revalida siempre, así los cambios aparecen sin vaciar la caché
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));

app.use(wrap(async (req, res, next) => {
  const uid = readToken(cookies(req).sid);
  req.user = null;
  if (uid) {
    const { data } = await sb.from('users').select('*').eq('id', uid).maybeSingle();
    req.user = data || null;
  }
  next();
}));
const needUser = (req, res, next) => (req.user ? next() : next(httpErr(401, 'Inicia sesión para continuar')));
const needAdmin = (req, res, next) => (req.user?.role === 'admin' ? next() : next(httpErr(403, 'Solo administración')));

async function getSettings() {
  const rows = await db(sb.from('settings').select('*'));
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

// ---------- auth ----------
app.post('/api/register', wrap(async (req, res) => {
  const { name, email, phone, password } = req.body || {};
  if (!name?.trim() || !email?.includes('@') || !password || password.length < 6) throw httpErr(400, 'Completa nombre, correo y una contraseña de mínimo 6 caracteres');
  const mail = email.trim().toLowerCase();
  if (mail.endsWith(NO_MAIL)) throw httpErr(400, 'Correo inválido');
  const { data: ex } = await sb.from('users').select('id').eq('email', mail).maybeSingle();
  if (ex) throw httpErr(409, 'Ese correo ya está registrado');
  const u = (await db(sb.from('users').insert({ name: name.trim(), email: mail, phone: phone?.trim() || null, password_hash: hashPassword(password), role: 'client' }).select()))[0];
  setSession(res, u.id);
  res.json({ user: publicUser(u) });
}));

app.post('/api/login', wrap(async (req, res) => {
  const { email, password } = req.body || {};
  const mail = (email || '').trim().toLowerCase();
  throttle(req.ip + mail);
  const { data: u } = await sb.from('users').select('*').eq('email', mail).maybeSingle();
  if (!u || !checkPassword(password || '', u.password_hash)) throw httpErr(401, 'Correo o contraseña incorrectos');
  setSession(res, u.id);
  res.json({ user: publicUser(u) });
}));
app.post('/api/logout', (req, res) => { res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0'); res.json({ ok: true }); });
app.get('/api/me', (req, res) => res.json({ user: publicUser(req.user) }));

// ---------- público ----------
app.get('/api/public', wrap(async (req, res) => {
  const [services, promos, settings] = await Promise.all([
    db(sb.from('services').select('*').eq('active', true).order('sort')),
    db(sb.from('promos').select('*').eq('active', true).order('created_at', { ascending: false })),
    getSettings(),
  ]);
  const t = today();
  const { data: gal } = await sb.from('gallery').select('*').eq('active', true).order('created_at', { ascending: false }); // sin tabla → vacío
  res.json({
    services,
    promos: promos.filter((p) => (!p.starts_on || p.starts_on <= t) && (!p.ends_on || p.ends_on >= t)),
    gallery: (gal || []).map(galleryItem),
    business: settings.business, bank: settings.bank, hours: settings.hours,
  });
}));

// disponibilidad de horarios
// Horario efectivo de un día: el ajuste de la admin para esa fecha (day_overrides) manda sobre el horario semanal.
async function dayConfig(date) {
  const hours = (await getSettings()).hours;
  const { data: ov } = await sb.from('day_overrides').select('*').eq('date', date).maybeSingle(); // si la tabla no existe, ov = null
  const dow = new Date(date + 'T12:00:00Z').getUTCDay();
  const step = hours.slot || 30;
  const weeklyClosed = (hours.closed_days || []).includes(dow);
  const closed = ov ? !!ov.closed : weeklyClosed;
  return { closed, open: ov?.open || hours.open, close: ov?.close || hours.close, step, blocked: ov?.blocked || [], override: ov || null, weeklyClosed };
}
async function freeSlots(date, duration, ignoreId) {
  if (date < today()) return [];
  const cfg = await dayConfig(date);
  if (cfg.closed) return [];
  const open = toMin(cfg.open), close = toMin(cfg.close), step = cfg.step;
  const booked = (await db(sb.from('appointments').select('id,time,duration_min').eq('date', date).neq('status', 'cancelada')))
    .filter((a) => a.id !== ignoreId).map((a) => [toMin(a.time), toMin(a.time) + a.duration_min]);
  const blocked = cfg.blocked.map((t) => [toMin(t), toMin(t) + step]);
  const busy = [...booked, ...blocked];
  const slots = [];
  for (let s = open; s + duration <= close; s += step) {
    if (date === today() && s <= nowMin()) continue;
    if (!busy.some(([b0, b1]) => s < b1 && s + duration > b0)) slots.push(toHHMM(s));
  }
  return slots;
}
app.get('/api/availability', wrap(async (req, res) => {
  const { date } = req.query, duration = Math.max(15, parseInt(req.query.duration) || 60);
  if (!isDate(date)) throw httpErr(400, 'Fecha inválida');
  res.json({ slots: await freeSlots(date, duration) });
}));

// ---------- crear cita ----------
async function buildAppointment({ service_ids, promo_id, date, time, notes, client_id, status }) {
  if (!Array.isArray(service_ids) || !service_ids.length) throw httpErr(400, 'Elige al menos un servicio');
  if (!isDate(date) || !/^\d{2}:\d{2}$/.test(time || '')) throw httpErr(400, 'Elige fecha y hora');
  const services = await db(sb.from('services').select('*').in('id', service_ids).eq('active', true));
  if (services.length !== new Set(service_ids).size) throw httpErr(400, 'Algún servicio ya no está disponible');
  const items = services.map((s) => ({ id: s.id, name: s.name, price: Number(s.price), duration_min: s.duration_min }));
  const subtotal = money(items.reduce((a, i) => a + i.price, 0));
  const duration = items.reduce((a, i) => a + i.duration_min, 0);
  let discount = 0, promo_title = null;
  if (promo_id) {
    const { data: p } = await sb.from('promos').select('*').eq('id', promo_id).maybeSingle();
    const t = today();
    const ok = p && p.active && (!p.starts_on || p.starts_on <= t) && (!p.ends_on || p.ends_on >= t) && (!p.service_id || items.some((i) => i.id === p.service_id));
    if (!ok) throw httpErr(400, 'La promoción no aplica a esta cita');
    const base = p.service_id ? items.find((i) => i.id === p.service_id).price : subtotal;
    discount = money(p.discount_type === 'percent' ? (base * p.discount_value) / 100 : Math.min(base, p.discount_value));
    promo_title = p.title;
  }
  const slots = await freeSlots(date, duration);
  if (!slots.includes(time)) throw httpErr(409, 'Ese horario ya no está disponible, elige otro');
  const row = { client_id, items, promo_id: promo_id || null, promo_title, date, time, duration_min: duration, subtotal, discount, total: money(subtotal - discount), status, notes: notes?.toString().slice(0, 500) || null };
  return (await db(sb.from('appointments').insert(row).select()))[0];
}

const APPT_SELECT = '*, client:users(id,name,email,phone), payments(*), invoice:invoices(id,number,status)';
const decorate = (a) => {
  const paid = money((a.payments || []).filter((p) => p.status === 'verificado').reduce((s, p) => s + Number(p.amount), 0));
  return { ...a, invoice: Array.isArray(a.invoice) ? a.invoice[0] || null : a.invoice, paid, balance: money(Number(a.total) - paid) };
};

// ---------- cliente ----------
app.get('/api/my/appointments', needUser, wrap(async (req, res) => {
  const rows = await db(sb.from('appointments').select(APPT_SELECT).eq('client_id', req.user.id).order('date', { ascending: false }).order('time', { ascending: false }));
  res.json(rows.map(decorate));
}));
app.post('/api/appointments', needUser, wrap(async (req, res) => {
  const a = await buildAppointment({ ...req.body, client_id: req.user.id, status: 'pendiente' });
  res.json(a);
}));
app.post('/api/appointments/:id/cancel', needUser, wrap(async (req, res) => {
  const { data: a } = await sb.from('appointments').select('*').eq('id', req.params.id).maybeSingle();
  if (!a || (a.client_id !== req.user.id && req.user.role !== 'admin')) throw httpErr(404, 'Cita no encontrada');
  if (!['pendiente', 'confirmada'].includes(a.status)) throw httpErr(400, 'Esta cita ya no se puede cancelar');
  await db(sb.from('appointments').update({ status: 'cancelada' }).eq('id', a.id));
  res.json({ ok: true });
}));

// subir comprobante / registrar pago
async function saveProof(appointmentId, dataUrl) {
  if (!dataUrl) return null;
  const m = /^data:(image\/(png|jpeg|webp));base64,(.+)$/.exec(dataUrl);
  if (!m) throw httpErr(400, 'El comprobante debe ser una imagen JPG, PNG o WebP');
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > 6 * 1024 * 1024) throw httpErr(400, 'La imagen pesa más de 6 MB');
  const ext = m[2] === 'jpeg' ? 'jpg' : m[2];
  const p = `${appointmentId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from(BUCKET).upload(p, buf, { contentType: m[1] });
  if (error) throw httpErr(500, 'No se pudo guardar la imagen: ' + error.message);
  return p;
}
async function addPayment(appt, body, user) {
  const amount = money(body.amount);
  if (!(amount > 0)) throw httpErr(400, 'Indica el monto');
  const method = ['transferencia', 'efectivo', 'tarjeta'].includes(body.method) ? body.method : 'transferencia';
  if (user.role !== 'admin' && method !== 'transferencia') throw httpErr(403, 'Solo transferencias');
  const proof_path = await saveProof(appt.id, body.proof);
  if (method === 'transferencia' && !proof_path && user.role !== 'admin') throw httpErr(400, 'Sube la imagen del comprobante');
  const instant = user.role === 'admin' && method !== 'transferencia';
  const row = { appointment_id: appt.id, amount, method, reference: body.reference?.toString().slice(0, 100) || null, proof_path, created_by: user.id, paid_on: today(),
    status: instant ? 'verificado' : 'pendiente', verified_on: instant ? today() : null, verified_at: instant ? new Date().toISOString() : null };
  return (await db(sb.from('payments').insert(row).select()))[0];
}
app.post('/api/appointments/:id/payments', needUser, wrap(async (req, res) => {
  const { data: a } = await sb.from('appointments').select('*').eq('id', req.params.id).maybeSingle();
  if (!a || (a.client_id !== req.user.id && req.user.role !== 'admin')) throw httpErr(404, 'Cita no encontrada');
  if (a.status === 'cancelada') throw httpErr(400, 'La cita está cancelada');
  res.json(await addPayment(a, req.body || {}, req.user));
}));

app.get('/api/payments/:id/proof', needUser, wrap(async (req, res) => {
  const { data: p } = await sb.from('payments').select('*, appointment:appointments(client_id)').eq('id', req.params.id).maybeSingle();
  if (!p?.proof_path || (req.user.role !== 'admin' && p.appointment.client_id !== req.user.id)) throw httpErr(404, 'Sin comprobante');
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(p.proof_path, 120);
  if (error) throw httpErr(500, error.message);
  res.redirect(data.signedUrl);
}));

// ---------- admin: citas ----------
app.get('/api/admin/appointments', needAdmin, wrap(async (req, res) => {
  let q = sb.from('appointments').select(APPT_SELECT).order('date', { ascending: false }).order('time', { ascending: false }).limit(500);
  if (req.query.status) q = q.eq('status', req.query.status);
  if (isDate(req.query.from)) q = q.gte('date', req.query.from);
  if (isDate(req.query.to)) q = q.lte('date', req.query.to);
  res.json((await db(q)).map(decorate));
}));
app.post('/api/admin/appointments', needAdmin, wrap(async (req, res) => {
  const { client_id } = req.body || {};
  const { data: c } = await sb.from('users').select('id').eq('id', client_id || '').maybeSingle();
  if (!c) throw httpErr(400, 'Elige un cliente');
  res.json(await buildAppointment({ ...req.body, client_id, status: 'confirmada' }));
}));

async function ensureInvoice(appt) {
  const { data: ex } = await sb.from('invoices').select('*').eq('appointment_id', appt.id).maybeSingle();
  if (ex) return ex;
  const { data: c } = await sb.from('users').select('name').eq('id', appt.client_id).maybeSingle();
  return (await db(sb.from('invoices').insert({ appointment_id: appt.id, client_id: appt.client_id, client_name: c?.name, items: appt.items, subtotal: appt.subtotal, discount: appt.discount, total: appt.total, issued_on: today() }).select()))[0];
}
app.patch('/api/admin/appointments/:id', needAdmin, wrap(async (req, res) => {
  const { status } = req.body || {};
  if (!['pendiente', 'confirmada', 'completada', 'cancelada'].includes(status)) throw httpErr(400, 'Estado inválido');
  const a = (await db(sb.from('appointments').update({ status }).eq('id', req.params.id).select()))[0];
  if (!a) throw httpErr(404, 'Cita no encontrada');
  if (status === 'completada') await ensureInvoice(a);
  res.json(a);
}));
app.post('/api/admin/appointments/:id/invoice', needAdmin, wrap(async (req, res) => {
  const { data: a } = await sb.from('appointments').select('*').eq('id', req.params.id).maybeSingle();
  if (!a) throw httpErr(404, 'Cita no encontrada');
  res.json(await ensureInvoice(a));
}));

// ---------- admin: pagos ----------
app.get('/api/admin/payments', needAdmin, wrap(async (req, res) => {
  let q = sb.from('payments').select('*, appointment:appointments(id,date,time,total,items, client:users(name,phone))').order('created_at', { ascending: false }).limit(300);
  if (req.query.status) q = q.eq('status', req.query.status);
  res.json(await db(q));
}));
app.post('/api/admin/payments/:id/:action(verify|reject)', needAdmin, wrap(async (req, res) => {
  const ok = req.params.action === 'verify';
  const upd = ok ? { status: 'verificado', verified_on: today(), verified_at: new Date().toISOString() } : { status: 'rechazado', verified_on: null, verified_at: null };
  const p = (await db(sb.from('payments').update(upd).eq('id', req.params.id).select()))[0];
  if (!p) throw httpErr(404, 'Pago no encontrado');
  if (ok) { // al verificar un pago, una cita pendiente pasa a confirmada
    await sb.from('appointments').update({ status: 'confirmada' }).eq('id', p.appointment_id).eq('status', 'pendiente');
  }
  res.json(p);
}));

// ---------- admin: servicios y promos ----------
const cleanService = (b) => {
  if (!b.name?.trim() || !b.category?.trim()) throw httpErr(400, 'Nombre y categoría son obligatorios');
  const price = money(b.price);
  if (!(price >= 0)) throw httpErr(400, 'Precio inválido');
  return { name: b.name.trim(), category: b.category.trim(), description: b.description?.trim() || null, price, duration_min: Math.max(15, parseInt(b.duration_min) || 60), active: b.active !== false, sort: parseInt(b.sort) || 0 };
};
app.get('/api/admin/services', needAdmin, wrap(async (req, res) => res.json(await db(sb.from('services').select('*').order('sort')))));
app.post('/api/admin/services', needAdmin, wrap(async (req, res) => res.json((await db(sb.from('services').insert(cleanService(req.body || {})).select()))[0])));
app.put('/api/admin/services/:id', needAdmin, wrap(async (req, res) => res.json((await db(sb.from('services').update(cleanService(req.body || {})).eq('id', req.params.id).select()))[0])));
app.delete('/api/admin/services/:id', needAdmin, wrap(async (req, res) => {
  // Borrado real. Citas y facturas guardan una copia del servicio, así que el historial no se pierde.
  // Las promos que eran solo para este servicio se eliminan (si no, pasarían a aplicar a toda la cita).
  await db(sb.from('promos').delete().eq('service_id', req.params.id));
  await db(sb.from('services').delete().eq('id', req.params.id));
  res.json({ ok: true });
}));
app.patch('/api/admin/services/:id/active', needAdmin, wrap(async (req, res) => {
  await db(sb.from('services').update({ active: !!req.body?.active }).eq('id', req.params.id)); res.json({ ok: true });
}));
app.patch('/api/admin/promos/:id/active', needAdmin, wrap(async (req, res) => {
  await db(sb.from('promos').update({ active: !!req.body?.active }).eq('id', req.params.id)); res.json({ ok: true });
}));

const cleanPromo = (b) => {
  if (!b.title?.trim()) throw httpErr(400, 'Ponle un título a la promo');
  const v = money(b.discount_value);
  if (!(v > 0)) throw httpErr(400, 'Descuento inválido');
  const type = b.discount_type === 'amount' ? 'amount' : 'percent';
  if (type === 'percent' && v > 100) throw httpErr(400, 'El porcentaje no puede pasar de 100');
  return { title: b.title.trim(), description: b.description?.trim() || null, discount_type: type, discount_value: v, service_id: b.service_id || null, starts_on: isDate(b.starts_on) ? b.starts_on : null, ends_on: isDate(b.ends_on) ? b.ends_on : null, active: b.active !== false };
};
app.get('/api/admin/promos', needAdmin, wrap(async (req, res) => res.json(await db(sb.from('promos').select('*').order('created_at', { ascending: false })))));
app.post('/api/admin/promos', needAdmin, wrap(async (req, res) => res.json((await db(sb.from('promos').insert(cleanPromo(req.body || {})).select()))[0])));
app.put('/api/admin/promos/:id', needAdmin, wrap(async (req, res) => res.json((await db(sb.from('promos').update(cleanPromo(req.body || {})).eq('id', req.params.id).select()))[0])));
app.delete('/api/admin/promos/:id', needAdmin, wrap(async (req, res) => { await db(sb.from('promos').delete().eq('id', req.params.id)); res.json({ ok: true }); }));

// ---------- admin: facturas, clientes, ajustes ----------
app.get('/api/admin/invoices', needAdmin, wrap(async (req, res) => {
  let q = sb.from('invoices').select('*, appointment:appointments(date,time,payments(amount,status,method))').order('number', { ascending: false }).limit(500);
  if (isDate(req.query.from)) q = q.gte('issued_on', req.query.from);
  if (isDate(req.query.to)) q = q.lte('issued_on', req.query.to);
  const rows = await db(q);
  res.json(rows.map((i) => ({ ...i, paid: money((i.appointment?.payments || []).filter((p) => p.status === 'verificado').reduce((s, p) => s + Number(p.amount), 0)) })));
}));
app.post('/api/admin/invoices/:id/void', needAdmin, wrap(async (req, res) => { await db(sb.from('invoices').update({ status: 'anulada' }).eq('id', req.params.id)); res.json({ ok: true }); }));

app.get('/api/admin/clients', needAdmin, wrap(async (req, res) => {
  const users = await db(sb.from('users').select('id,name,email,phone,created_at').eq('role', 'client').order('created_at', { ascending: false }));
  const appts = await db(sb.from('appointments').select('client_id,status,total'));
  res.json(users.map((u) => { const m = appts.filter((a) => a.client_id === u.id); return { ...u, email: u.email.endsWith(NO_MAIL) ? null : u.email, can_login: !u.email.endsWith(NO_MAIL), visits: m.filter((a) => a.status === 'completada').length, spent: money(m.filter((a) => a.status === 'completada').reduce((s, a) => s + Number(a.total), 0)) }; }));
}));

// La admin registra clientes (por ejemplo las que llegan sin cuenta). Correo y clave son opcionales:
// sin ellos el cliente queda registrado para citas y facturas, pero no puede iniciar sesión.
const NO_MAIL = '@sin-correo.local';
async function cleanClient(b, id) {
  const name = b.name?.toString().trim();
  if (!name) throw httpErr(400, 'Escribe el nombre del cliente');
  const phone = b.phone?.toString().trim() || null;
  const email = b.email?.toString().trim().toLowerCase() || '';
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw httpErr(400, 'Correo inválido');
  if (!email && !phone) throw httpErr(400, 'Escribe al menos un teléfono o un correo');
  if (b.password && b.password.length < 6) throw httpErr(400, 'La contraseña debe tener mínimo 6 caracteres');
  if (b.password && !email) throw httpErr(400, 'Para darle contraseña necesitas su correo');
  if (email) {
    const { data: ex } = await sb.from('users').select('id').eq('email', email).maybeSingle();
    if (ex && ex.id !== id) throw httpErr(409, 'Ese correo ya está registrado');
  }
  return { name: name.slice(0, 100), phone, email };
}
app.post('/api/admin/clients', needAdmin, wrap(async (req, res) => {
  const c = await cleanClient(req.body || {});
  const row = { name: c.name, phone: c.phone, email: c.email || `${crypto.randomUUID()}${NO_MAIL}`, role: 'client',
    password_hash: hashPassword(req.body.password || crypto.randomBytes(18).toString('hex')) };
  const u = (await db(sb.from('users').insert(row).select('id,name,phone')))[0];
  res.json(u);
}));
app.put('/api/admin/clients/:id', needAdmin, wrap(async (req, res) => {
  const { data: cur } = await sb.from('users').select('id,email,role').eq('id', req.params.id).maybeSingle();
  if (!cur || cur.role !== 'client') throw httpErr(404, 'Cliente no encontrado');
  const c = await cleanClient(req.body || {}, cur.id);
  const upd = { name: c.name, phone: c.phone };
  if (c.email) upd.email = c.email;
  else if (!cur.email.endsWith(NO_MAIL)) throw httpErr(400, 'No puedes quitarle el correo a un cliente con acceso');
  if (req.body.password) upd.password_hash = hashPassword(req.body.password);
  await db(sb.from('users').update(upd).eq('id', cur.id));
  res.json({ ok: true });
}));

app.get('/api/admin/settings', needAdmin, wrap(async (req, res) => res.json(await getSettings())));
app.put('/api/admin/settings/:key(business|bank|hours)', needAdmin, wrap(async (req, res) => {
  let v = req.body || {};
  if (req.params.key === 'business') {
    const t = (x, n = 200) => (x ?? '').toString().trim().slice(0, n);
    v = { name: t(v.name, 80), contact_name: t(v.contact_name, 80), phone: t(v.phone, 40), email: t(v.email, 120), address: t(v.address, 200), instagram: t(v.instagram, 80), facebook: t(v.facebook, 120), about: t(v.about, 400) };
  }
  if (req.params.key === 'hours') {
    if (!/^\d{2}:\d{2}$/.test(v.open) || !/^\d{2}:\d{2}$/.test(v.close) || toMin(v.open) >= toMin(v.close)) throw httpErr(400, 'Horario inválido');
    v.slot = [15, 30, 60].includes(+v.slot) ? +v.slot : 30;
    v.closed_days = (v.closed_days || []).map(Number).filter((n) => n >= 0 && n <= 6);
  }
  await db(sb.from('settings').upsert({ key: req.params.key, value: v }));
  res.json(v);
}));

// ---------- admin: habilitar / bloquear horarios por día ----------
app.get('/api/admin/day', needAdmin, wrap(async (req, res) => {
  const { date } = req.query;
  if (!isDate(date)) throw httpErr(400, 'Fecha inválida');
  const cfg = await dayConfig(date);
  const booked = await db(sb.from('appointments').select('time,duration_min,status,client:users(name)').eq('date', date).neq('status', 'cancelada'));
  const slots = [];
  if (!cfg.closed) for (let s = toMin(cfg.open); s + cfg.step <= toMin(cfg.close); s += cfg.step) {
    const t = toHHMM(s), b = booked.find((a) => s < toMin(a.time) + a.duration_min && s + cfg.step > toMin(a.time));
    slots.push({ time: t, state: b ? 'booked' : cfg.blocked.includes(t) ? 'blocked' : 'free', who: b?.client?.name || null });
  }
  res.json({ date, closed: cfg.closed, open: cfg.open, close: cfg.close, step: cfg.step, custom: !!cfg.override, weeklyClosed: cfg.weeklyClosed, slots });
}));
app.put('/api/admin/day', needAdmin, wrap(async (req, res) => {
  const { date, closed, open, close, blocked } = req.body || {};
  if (!isDate(date)) throw httpErr(400, 'Fecha inválida');
  const okT = (t) => /^\d{2}:\d{2}$/.test(t || '');
  if (open && close && (!okT(open) || !okT(close) || toMin(open) >= toMin(close))) throw httpErr(400, 'Horario inválido');
  const row = { date, closed: !!closed, open: open || null, close: close || null, blocked: (Array.isArray(blocked) ? blocked : []).filter(okT) };
  const { error } = await sb.from('day_overrides').upsert(row);
  if (error) throw httpErr(500, /day_overrides/.test(error.message) ? 'Falta crear la tabla day_overrides: ejecuta supabase/migrations/002_day_overrides.sql en Supabase' : error.message);
  res.json({ ok: true });
}));
app.delete('/api/admin/day', needAdmin, wrap(async (req, res) => {
  if (!isDate(req.query.date)) throw httpErr(400, 'Fecha inválida');
  await db(sb.from('day_overrides').delete().eq('date', req.query.date)); res.json({ ok: true });
}));
app.get('/api/admin/overrides', needAdmin, wrap(async (req, res) => {
  const { data } = await sb.from('day_overrides').select('*').gte('date', today()).order('date').limit(60);
  res.json(data || []);
}));

// ---------- admin: galería "Nuestro trabajo" ----------
const GALLERY = 'galeria';
const galleryItem = (g) => ({ id: g.id, title: g.title, description: g.description, active: g.active, url: sb.storage.from(GALLERY).getPublicUrl(g.image_path).data.publicUrl });
async function saveGalleryImage(dataUrl) {
  const m = /^data:(image\/(png|jpeg|webp));base64,(.+)$/.exec(dataUrl || '');
  if (!m) throw httpErr(400, 'Sube una imagen JPG, PNG o WebP');
  const buf = Buffer.from(m[3], 'base64');
  if (buf.length > 6 * 1024 * 1024) throw httpErr(400, 'La imagen pesa más de 6 MB');
  const p = `${crypto.randomUUID()}.${m[2] === 'jpeg' ? 'jpg' : m[2]}`;
  const { error } = await sb.storage.from(GALLERY).upload(p, buf, { contentType: m[1], cacheControl: '31536000' });
  if (error) throw httpErr(500, 'No se pudo guardar la imagen: ' + error.message);
  return p;
}
const galleryErr = (e) => (/gallery/.test(e.message) ? httpErr(500, 'Falta crear la tabla gallery: ejecuta supabase/migrations/003_gallery.sql en Supabase') : e);
const cleanGallery = (b) => {
  if (!b.title?.trim()) throw httpErr(400, 'Ponle un título al diseño');
  return { title: b.title.trim().slice(0, 100), description: b.description?.toString().trim().slice(0, 400) || null };
};
app.get('/api/admin/gallery', needAdmin, wrap(async (req, res) => {
  const { data, error } = await sb.from('gallery').select('*').order('created_at', { ascending: false });
  if (error) throw galleryErr(error);
  res.json(data.map(galleryItem));
}));
app.post('/api/admin/gallery', needAdmin, wrap(async (req, res) => {
  const row = { ...cleanGallery(req.body || {}), image_path: await saveGalleryImage(req.body.image) };
  const { data, error } = await sb.from('gallery').insert(row).select();
  if (error) { await sb.storage.from(GALLERY).remove([row.image_path]); throw galleryErr(error); }
  res.json(galleryItem(data[0]));
}));
app.put('/api/admin/gallery/:id', needAdmin, wrap(async (req, res) => {
  const upd = cleanGallery(req.body || {});
  const { data: old } = await sb.from('gallery').select('image_path').eq('id', req.params.id).maybeSingle();
  if (!old) throw httpErr(404, 'No encontrado');
  if (req.body.image) upd.image_path = await saveGalleryImage(req.body.image);
  const g = (await db(sb.from('gallery').update(upd).eq('id', req.params.id).select()))[0];
  if (upd.image_path) await sb.storage.from(GALLERY).remove([old.image_path]);
  res.json(galleryItem(g));
}));
app.patch('/api/admin/gallery/:id/active', needAdmin, wrap(async (req, res) => {
  await db(sb.from('gallery').update({ active: !!req.body?.active }).eq('id', req.params.id)); res.json({ ok: true });
}));
app.delete('/api/admin/gallery/:id', needAdmin, wrap(async (req, res) => {
  const { data: g } = await sb.from('gallery').select('image_path').eq('id', req.params.id).maybeSingle();
  await db(sb.from('gallery').delete().eq('id', req.params.id));
  if (g) await sb.storage.from(GALLERY).remove([g.image_path]);
  res.json({ ok: true });
}));

// ---------- admin: reportes ----------
app.get('/api/admin/reports', needAdmin, wrap(async (req, res) => {
  const t = today();
  const from = isDate(req.query.from) ? req.query.from : t.slice(0, 8) + '01';
  const to = isDate(req.query.to) ? req.query.to : t;
  const year = to.slice(0, 4);

  const paid = await db(sb.from('payments').select('amount,method,verified_on,appointment_id').eq('status', 'verificado').gte('verified_on', year + '-01-01').lte('verified_on', year + '-12-31'));
  const inRange = paid.filter((p) => p.verified_on >= from && p.verified_on <= to);

  const daily = {}, byMethod = {};
  for (const p of inRange) {
    (daily[p.verified_on] ||= { date: p.verified_on, total: 0, count: 0 }); daily[p.verified_on].total += Number(p.amount); daily[p.verified_on].count++;
    byMethod[p.method] = (byMethod[p.method] || 0) + Number(p.amount);
  }
  const monthly = Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, '0')}`, total: 0, count: 0 }));
  for (const p of paid) { const m = monthly[+p.verified_on.slice(5, 7) - 1]; m.total += Number(p.amount); m.count++; }

  const appts = await db(sb.from('appointments').select('status,items,total,date').gte('date', from).lte('date', to));
  const byService = {};
  for (const a of appts.filter((x) => x.status === 'completada')) for (const i of a.items) { (byService[i.name] ||= { name: i.name, count: 0, total: 0 }); byService[i.name].count++; byService[i.name].total += Number(i.price); }
  const invoices = await db(sb.from('invoices').select('total,status').gte('issued_on', from).lte('issued_on', to));
  const pending = await db(sb.from('payments').select('amount').eq('status', 'pendiente'));
  const income = inRange.reduce((s, p) => s + Number(p.amount), 0);
  const validInv = invoices.filter((i) => i.status === 'emitida');

  res.json({
    from, to,
    totals: {
      income: money(income),
      today: money(paid.filter((p) => p.verified_on === t).reduce((s, p) => s + Number(p.amount), 0)),
      month: money(paid.filter((p) => p.verified_on.slice(0, 7) === t.slice(0, 7)).reduce((s, p) => s + Number(p.amount), 0)),
      pending_amount: money(pending.reduce((s, p) => s + Number(p.amount), 0)), pending_count: pending.length,
      appointments: appts.length, completed: appts.filter((a) => a.status === 'completada').length,
      requests: (await db(sb.from('appointments').select('id').eq('status', 'pendiente'))).length,
      invoices: validInv.length, invoiced: money(validInv.reduce((s, i) => s + Number(i.total), 0)),
      avg_ticket: inRange.length ? money(income / inRange.length) : 0,
    },
    daily: Object.values(daily).sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ ...d, total: money(d.total) })),
    monthly: monthly.map((m) => ({ ...m, total: money(m.total) })),
    byService: Object.values(byService).sort((a, b) => b.total - a.total),
    byMethod,
  });
}));

app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));
app.use((err, req, res, next) => {
  if (!err.status || err.status >= 500) console.error(err);
  res.status(err.status || 500).json({ error: err.status && err.status < 500 ? err.message : err.message || 'Error del servidor' });
});

// ---------- arranque ----------
async function bootstrap() {
  const { error: tErr } = await sb.from('settings').select('key').limit(1);
  if (tErr) { console.error('\n⚠  No se encontró la base de datos. Ejecuta supabase/schema.sql en el SQL Editor de Supabase.\n   Detalle:', tErr.message, '\n'); process.exit(1); }
  const { error: bErr } = await sb.storage.createBucket(BUCKET, { public: false, fileSizeLimit: 6 * 1024 * 1024 });
  if (bErr && !/already exists|duplicate/i.test(bErr.message)) console.warn('Bucket:', bErr.message);
  const { error: gErr } = await sb.storage.createBucket(GALLERY, { public: true, fileSizeLimit: 6 * 1024 * 1024 });
  if (gErr && !/already exists|duplicate/i.test(gErr.message)) console.warn('Bucket galería:', gErr.message);
  const { data: admin } = await sb.from('users').select('id').eq('role', 'admin').limit(1);
  if (!admin?.length) {
    if (!ADMIN_EMAIL || !ADMIN_PASSWORD) { console.warn('No hay administradora: define ADMIN_EMAIL y ADMIN_PASSWORD en .env'); return; }
    await db(sb.from('users').insert({ name: ADMIN_NAME || 'Admin', email: ADMIN_EMAIL.toLowerCase(), password_hash: hashPassword(ADMIN_PASSWORD), role: 'admin' }));
    console.log(`Administradora creada: ${ADMIN_EMAIL}  (cambia la contraseña del .env tras el primer ingreso)`);
  }
}
await bootstrap();
app.listen(PORT, () => console.log(`\n💅 Monse's Nail Studio → http://localhost:${PORT}\n`));
