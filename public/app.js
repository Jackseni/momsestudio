'use strict';
// ================= utilidades =================
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const L = (n) => 'L ' + Number(n || 0).toLocaleString('es-HN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const D = (d) => new Date(d + 'T12:00:00');
const fDate = (d) => D(d).toLocaleDateString('es-HN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const fShort = (d) => D(d).toLocaleDateString('es-HN', { day: '2-digit', month: 'short' });
const fTime = (t) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa' }).format(new Date());
const addDays = (d, n) => { const x = D(d); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const invNo = (n) => 'F-' + String(n).padStart(6, '0');

async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Algo salió mal');
  return j;
}
function toast(msg, err) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.className = ''), 3200);
}
const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };
function modal(html, wide) {
  $('#modal-root').innerHTML = `<div class="overlay" onmousedown="if(event.target===this)closeModal()"><div class="modal ${wide ? 'wide' : ''}"><button class="x no-print" onclick="closeModal()">×</button>${html}</div></div>`;
}
const closeModal = () => ($('#modal-root').innerHTML = '');
const chip = (s) => `<span class="chip ${s}">${s}</span>`;
function fileToDataUrl(file) { // reduce la imagen antes de subirla
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = rej;
    fr.onload = () => {
      const img = new Image();
      img.onerror = rej;
      img.onload = () => {
        const k = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.85));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

const S = { user: null, pub: null, badge: { requests: 0, pending: 0 } };
const A = {}; // manejadores globales para onclick
window.A = A; window.closeModal = closeModal;

// ================= arranque / router =================
async function boot() {
  const [me, pub] = await Promise.all([api('/api/me'), api('/api/public')]);
  S.user = me.user; S.pub = pub;
  window.addEventListener('hashchange', route);
  route();
}
async function route() {
  closeModal();
  const h = location.hash.replace(/^#\/?/, '') || '';
  const [page, sub] = h.split('/');
  if (S.user?.role === 'admin') { try { const r = await api('/api/admin/reports'); S.badge = { requests: r.totals.requests, pending: r.totals.pending_count }; } catch {} }
  clearInterval(window._car);
  renderNav(page);
  window.scrollTo(0, 0);
  const v = { '': Home, servicios: Home, contacto: Contact, login: Login, registro: Register, agendar: Book, 'mis-citas': MyAppts, admin: Admin }[page];
  if (!v) return (location.hash = '#/');
  try { await v(sub || ''); } catch (e) { $('#app').innerHTML = `<div class="wrap empty">${esc(e.message)}</div>`; }
}
function renderNav(page) {
  const u = S.user, on = (p) => (page === p ? 'on' : '');
  $('#nav').innerHTML = `<div class="topbar"><div class="wrap">
    <a class="brand" href="#/"><img src="/img/logo.png" alt="Monse's Nail Studio"></a>
    <nav class="menu">
      <a href="#/" class="hide-sm ${on('')}">Inicio</a>
      <a href="#/contacto" class="${on('contacto')}">Contáctanos</a>
      ${u?.role === 'admin' ? `<a href="#/admin" class="${on('admin')}">Panel</a>` : u ? `<a href="#/mis-citas" class="${on('mis-citas')}">Mis citas</a>` : ''}
      ${u?.role !== 'admin' ? `<a href="#/agendar" class="hide-sm ${on('agendar')}">Agendar</a>` : ''}
      ${u ? `<a href="#" onclick="A.logout();return false">Salir</a>` : `<a href="#/login" class="${on('login')}">Ingresar</a><a class="btn sm" href="#/registro">Crear cuenta</a>`}
    </nav></div></div>`;
}
A.logout = guard(async () => { await api('/api/logout', 'POST'); S.user = null; location.hash = '#/'; route(); });

// ================= público =================
function discountLabel(p) { return p.discount_type === 'percent' ? `${Number(p.discount_value)}% OFF` : `${L(p.discount_value)} OFF`; }
function Home() {
  const { services, promos, business } = S.pub;
  const cats = [...new Set(services.map((s) => s.category))];
  $('#app').innerHTML = `
  <section class="hero"><div class="wrap">
    <div>
      <span class="eyebrow">Nail Studio ✦ Arte en tus manos</span>
      <h1 class="mt">Uñas que <em>enamoran</em>,<br>detalles que brillan</h1>
      <p>Acrílicas, builder gel, permanente y pedicura spa. Reserva tu cita en minutos y paga por transferencia, sin filas ni complicaciones.</p>
      <div class="row"><a class="btn" href="#/agendar">Agendar mi cita</a><a class="btn ghost" href="#servicios" onclick="document.getElementById('servicios').scrollIntoView();return false">Ver servicios</a></div>
    </div>
    <div class="arch"><img src="/img/hero.jpg" alt="Monse's Nail Studio"><span class="sparkle" style="top:18%;left:14%">✦</span><span class="sparkle" style="bottom:12%;right:12%;font-size:1rem">✦</span></div>
  </div></section>

  ${promos.length ? `<section class="block" style="padding-top:20px"><div class="wrap">
    <div class="title"><span class="eyebrow">Solo para ti</span><h2>Promociones</h2></div>
    <div class="grid g3">${promos.map((p) => `<div class="card promo"><span class="tag">PROMO</span><b>${discountLabel(p)}</b><h3 style="font-size:1.25rem;margin:4px 0">${esc(p.title)}</h3><p class="muted">${esc(p.description || '')}</p>
      ${p.ends_on ? `<small class="muted">Válida hasta ${fShort(p.ends_on)}</small>` : ''}</div>`).join('')}</div></div></section>` : ''}

  ${S.pub.gallery?.length ? `<section class="block" id="trabajos" style="padding-bottom:30px"><div class="wrap">
    <div class="title"><span class="eyebrow">Inspírate</span><h2>Nuestro trabajo</h2></div>
    <div class="car-wrap"><button class="car-btn l" aria-label="Anterior" onclick="A.carMove(-1)">‹</button>
      <div class="car" id="car">${S.pub.gallery.map((g, i) => `<figure class="car-item" onclick="A.openWork(${i})"><img loading="lazy" src="${esc(g.url)}" alt="${esc(g.title)}"><figcaption><b class="serif">${esc(g.title)}</b>${g.description ? `<small>${esc(g.description)}</small>` : ''}</figcaption></figure>`).join('')}</div>
      <button class="car-btn r" aria-label="Siguiente" onclick="A.carMove(1)">›</button></div>
  </div></section>` : ''}

  <section class="block" id="servicios" style="background:#fff"><div class="wrap">
    <div class="title"><span class="eyebrow">Menú de belleza</span><h2>Nuestros servicios</h2></div>
    ${cats.map((c) => `<div class="cat-title serif">${esc(c)}</div><div class="grid g2">${services.filter((s) => s.category === c).map((s) => `
      <div class="card svc"><div><h4>${esc(s.name)}</h4><small>${esc(s.description || '')}</small><small>⏱ ${s.duration_min} min</small></div><div class="price">${L(s.price)}</div></div>`).join('')}</div>`).join('')}
    <div class="quality mt2"><span class="q-ico">✔</span><p>Trabajamos únicamente con materiales de<br><b class="serif">calidad y de uso profesional.</b></p><span class="q-ico">♡</span></div>
    <div class="center mt2"><a class="btn" href="#/agendar">Reservar ahora</a></div>
  </div></section>

  <section class="block"><div class="wrap">
    <div class="title"><span class="eyebrow">Así de fácil</span><h2>Cómo funciona</h2></div>
    <div class="grid g4 steps">
      ${[['Crea tu cuenta', 'Regístrate con tu correo en un minuto.'], ['Elige tu servicio', 'Escoge uno o varios y tu horario favorito.'], ['Transfiere y envía comprobante', 'Sube la foto de tu depósito desde tu cuenta.'], ['Te confirmamos', 'Verificamos tu pago y listo, ¡te esperamos!']].map((s, i) => `<div class="card"><div class="n">${i + 1}</div><b>${s[0]}</b><p class="muted" style="font-size:.85rem">${s[1]}</p></div>`).join('')}
    </div></div></section>

  <section class="block" id="contacto" style="padding-top:20px"><div class="wrap"><div class="title"><span class="eyebrow">Hablemos</span><h2>Contáctanos</h2></div>${contactHTML()}</div></section>
  ${footerHTML()}`;
  startCarousel();
}
function startCarousel() {
  const car = $('#car'); if (!car) return;
  let paused = false;
  car.addEventListener('mouseenter', () => (paused = true)); car.addEventListener('mouseleave', () => (paused = false));
  car.addEventListener('touchstart', () => (paused = true), { passive: true }); car.addEventListener('touchend', () => setTimeout(() => (paused = false), 4000));
  window._car = setInterval(() => { if (!paused && document.body.contains(car)) A.carMove(1); }, 3500);
}
A.carMove = (dir) => {
  const car = $('#car'); if (!car) return;
  const step = (car.firstElementChild?.offsetWidth || 280) + 16;
  const end = car.scrollLeft + car.clientWidth >= car.scrollWidth - 6;
  if (dir > 0 && end) car.scrollTo({ left: 0, behavior: 'smooth' });
  else if (dir < 0 && car.scrollLeft < 6) car.scrollTo({ left: car.scrollWidth, behavior: 'smooth' });
  else car.scrollBy({ left: dir * step, behavior: 'smooth' });
};
A.openWork = (i) => { const g = S.pub.gallery[i]; modal(`<img class="proof" style="margin-top:22px" src="${esc(g.url)}" alt="${esc(g.title)}"><h3 class="center">${esc(g.title)}</h3><p class="muted center">${esc(g.description || '')}</p><div class="center mt"><a class="btn" href="#/agendar">Quiero este diseño</a></div>`); };
const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
function hoursText(h) {
  if (!h) return '';
  const order = [1, 2, 3, 4, 5, 6, 0], open = order.filter((d) => !(h.closed_days || []).includes(d));
  const idx = open.map((d) => order.indexOf(d));
  const names = open.length > 2 && idx.every((v, i) => i === 0 || v === idx[i - 1] + 1) ? `${DAYS[open[0]]} a ${DAYS[open[open.length - 1]]}` : open.map((d) => DAYS[d]).join(', ');
  return `${names} · ${fTime(h.open)} – ${fTime(h.close)}`;
}
function contactHTML() {
  const b = S.pub.business || {}, wa = (b.phone || '').replace(/\D/g, '');
  const item = (ico, t, body) => `<div class="card center"><div class="n" style="width:46px;height:46px;border-radius:50%;background:var(--blush);display:grid;place-items:center;margin:0 auto 10px;font-size:1.3rem">${ico}</div><small class="muted">${t}</small><div style="font-weight:500;margin-top:2px;word-break:break-word">${body}</div></div>`;
  return `<div class="grid g3">
    ${b.contact_name ? item('👩', 'Atiende', esc(b.contact_name)) : ''}
    ${b.phone ? item('📱', 'Teléfono / WhatsApp', `<a href="tel:${esc(b.phone.replace(/[^\d+]/g, ''))}">${esc(b.phone)}</a>`) : ''}
    ${b.email ? item('✉️', 'Correo', `<a href="mailto:${esc(b.email)}">${esc(b.email)}</a>`) : ''}
    ${b.address ? item('📍', 'Dirección', esc(b.address)) : ''}
    ${item('🕒', 'Horario de atención', esc(hoursText(S.pub.hours)))}
    ${b.instagram ? item('📸', 'Instagram', esc(b.instagram)) : ''}
    ${b.facebook ? item('💬', 'Facebook', esc(b.facebook)) : ''}
  </div>
  ${b.about ? `<p class="center muted mt2" style="max-width:560px;margin-inline:auto">${esc(b.about)}</p>` : ''}
  <div class="row mt2" style="justify-content:center">
    ${wa ? `<a class="btn ok" target="_blank" rel="noopener" href="https://wa.me/${wa}?text=${encodeURIComponent('Hola, quisiera información sobre sus servicios 💅')}">Escribir por WhatsApp</a>` : ''}
    <a class="btn" href="#/agendar">Agendar cita</a></div>`;
}
function footerHTML() {
  const b = S.pub.business || {};
  return `<footer><img src="/img/logo.png" alt=""><p class="mt">${esc(b.name || '')} ${b.address ? '· ' + esc(b.address) : ''}</p>
    <p>${b.phone ? '📞 ' + esc(b.phone) : ''} ${b.email ? ' · ✉️ ' + esc(b.email) : ''} ${b.instagram ? ' · ' + esc(b.instagram) : ''}</p></footer>`;
}
function Contact() {
  $('#app').innerHTML = `<div class="wrap" style="padding:44px 20px 20px"><div class="title"><span class="eyebrow">Hablemos</span><h1 style="font-size:clamp(2.2rem,6vw,3.4rem)">Contáctanos</h1><p class="muted mt">Resolvemos tus dudas y te ayudamos a elegir tu diseño ideal.</p></div>${contactHTML()}</div>${footerHTML()}`;
}

function authForm(kind) {
  const reg = kind === 'reg';
  $('#app').innerHTML = `<div class="wrap"><div class="card auth">
    <img src="/img/logo.png" alt=""><h2 class="center">${reg ? 'Crea tu cuenta' : 'Te damos la bienvenida'}</h2>
    <p class="muted center">${reg ? 'Para agendar necesitas una cuenta' : 'Ingresa para ver y agendar tus citas'}</p>
    <form onsubmit="A.auth(event,${reg})">
      ${reg ? `<label>Nombre completo</label><input name="name" required autocomplete="name"><label>Teléfono / WhatsApp</label><input name="phone" type="tel" autocomplete="tel">` : ''}
      <label>Correo</label><input name="email" type="email" required autocomplete="email">
      <label>Contraseña</label><input name="password" type="password" required minlength="6" autocomplete="${reg ? 'new-password' : 'current-password'}">
      <button class="btn mt2" style="width:100%">${reg ? 'Registrarme' : 'Entrar'}</button>
    </form>
    <p class="center mt muted">${reg ? '¿Ya tienes cuenta? <a href="#/login">Ingresa</a>' : '¿Primera vez? <a href="#/registro">Crea tu cuenta</a>'}</p>
  </div></div>`;
}
const Login = () => authForm('login');
const Register = () => authForm('reg');
A.auth = guard(async (e, reg) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target));
  const r = await api(reg ? '/api/register' : '/api/login', 'POST', body);
  S.user = r.user;
  location.hash = r.user.role === 'admin' ? '#/admin' : (S.next || '#/mis-citas'); S.next = null;
  route();
});

// ================= agendar (cliente y admin) =================
const bk = { sel: new Set(), promo: '', date: '', time: '', notes: '', client: '', slots: null };
function bookingHTML(clients) {
  const { services, promos } = S.pub;
  const cats = [...new Set(services.map((s) => s.category))];
  return `<div class="book grid" style="grid-template-columns:1.5fr 1fr;align-items:start">
    <div>
      ${clients ? `<div class="card" style="margin-bottom:14px"><label style="margin-top:0">Cliente</label><select onchange="bk.client=this.value"><option value="">— Elige —</option>${clients.map((c) => `<option value="${c.id}" ${bk.client === c.id ? 'selected' : ''}>${esc(c.name)} · ${esc(c.phone || c.email || '')}</option>`).join('')}</select><button type="button" class="btn ghost sm mt" onclick="A.clientModal('',true)">+ Registrar cliente nuevo</button></div>` : ''}
      <div class="card"><h3>1 · Servicios</h3>
        ${cats.map((c) => `<p class="cat-title serif" style="font-size:1.25rem;margin:16px 0 8px">${esc(c)}</p>${services.filter((s) => s.category === c).map((s) => `
          <label class="check"><input type="checkbox" ${bk.sel.has(s.id) ? 'checked' : ''} onchange="A.toggleSvc('${s.id}',this.checked)"><span>${esc(s.name)}<small class="muted" style="display:block">${s.duration_min} min</small></span><span class="price">${L(s.price)}</span></label>`).join('')}`).join('')}
      </div>
      <div class="card mt"><h3>2 · Fecha y hora</h3>
        <label>Día</label><input type="date" min="${todayStr()}" value="${bk.date}" onchange="A.pickDate(this.value)">
        <label>Horarios disponibles</label><div class="slots" id="slots"></div>
        <label>Notas (opcional)</label><textarea rows="2" maxlength="500" placeholder="Diseño, color, inspiración…" oninput="bk.notes=this.value">${esc(bk.notes)}</textarea>
      </div>
    </div>
    <div class="card summary" id="summary"></div></div>`;
}
function bkItems() { return S.pub.services.filter((s) => bk.sel.has(s.id)); }
function eligiblePromos() { const items = bkItems(); return S.pub.promos.filter((p) => !p.service_id || items.some((i) => i.id === p.service_id)); }
function bkTotals() {
  const items = bkItems(), sub = items.reduce((a, i) => a + Number(i.price), 0), dur = items.reduce((a, i) => a + i.duration_min, 0);
  const p = eligiblePromos().find((x) => x.id === bk.promo);
  let disc = 0;
  if (p) { const base = p.service_id ? Number(items.find((i) => i.id === p.service_id).price) : sub; disc = p.discount_type === 'percent' ? base * p.discount_value / 100 : Math.min(base, p.discount_value); }
  return { items, sub, dur, disc, total: sub - disc, p };
}
function paintSummary(clientMode) {
  const t = bkTotals(), el = $('#summary'); if (!el) return;
  if (bk.promo && !t.p) bk.promo = '';
  const promos = eligiblePromos();
  el.innerHTML = `<h3>Tu cita</h3>
    ${t.items.length ? t.items.map((i) => `<div class="line"><span>${esc(i.name)}</span><span>${L(i.price)}</span></div>`).join('') : '<p class="muted">Aún no eliges servicios</p>'}
    ${promos.length ? `<label>Promoción</label><select onchange="bk.promo=this.value;paintSummary()"><option value="">Sin promoción</option>${promos.map((p) => `<option value="${p.id}" ${bk.promo === p.id ? 'selected' : ''}>${esc(p.title)} (${discountLabel(p)})</option>`).join('')}</select>` : ''}
    ${t.disc ? `<div class="line" style="color:var(--ok)"><span>Descuento</span><span>− ${L(t.disc)}</span></div>` : ''}
    <div class="line tot"><span>Total</span><span>${L(t.total)}</span></div>
    ${t.dur ? `<small class="muted">Duración aprox. ${t.dur} min</small>` : ''}
    <p class="mt"><b>${bk.date ? fDate(bk.date) : 'Sin fecha'}</b> ${bk.time ? '· ' + fTime(bk.time) : ''}</p>
    <button class="btn mt" style="width:100%" onclick="A.submitBooking()">${S.user?.role === 'admin' ? 'Crear cita' : 'Solicitar cita'}</button>
    <small class="muted" style="display:block;margin-top:10px">${S.user?.role === 'admin' ? '' : 'Tu cita queda pendiente hasta que se verifique tu pago por transferencia.'}</small>`;
}
window.bk = bk; window.paintSummary = paintSummary;
A.toggleSvc = (id, on) => { on ? bk.sel.add(id) : bk.sel.delete(id); bk.time = ''; paintSummary(); loadSlots(); };
A.pickDate = (d) => { bk.date = d; bk.time = ''; paintSummary(); loadSlots(); };
async function loadSlots() {
  const el = $('#slots'); if (!el) return;
  const dur = bkTotals().dur || 60;
  if (!bk.date) return (el.innerHTML = '<span class="muted">Elige un día</span>');
  try {
    const { slots } = await api(`/api/availability?date=${bk.date}&duration=${dur}`);
    el.innerHTML = slots.length ? slots.map((s) => `<button type="button" class="slot ${bk.time === s ? 'on' : ''}" onclick="A.pickTime('${s}')">${fTime(s)}</button>`).join('') : '<span class="muted">No hay horarios ese día 💔 prueba otro</span>';
  } catch (e) { el.textContent = e.message; }
}
A.pickTime = (t) => { bk.time = t; paintSummary(); loadSlots(); };
A.submitBooking = guard(async () => {
  const admin = S.user?.role === 'admin';
  const body = { service_ids: [...bk.sel], promo_id: bk.promo || null, date: bk.date, time: bk.time, notes: bk.notes };
  if (admin) { if (!bk.client) throw new Error('Elige un cliente'); body.client_id = bk.client; }
  await api(admin ? '/api/admin/appointments' : '/api/appointments', 'POST', body);
  Object.assign(bk, { sel: new Set(), promo: '', date: '', time: '', notes: '', client: '' });
  toast(admin ? 'Cita creada ✨' : '¡Cita solicitada! Ahora sube tu comprobante 💖');
  if (admin) { closeModal(); route(); } else location.hash = '#/mis-citas';
});
async function Book() {
  if (!S.user) { S.next = '#/agendar'; toast('Crea tu cuenta o ingresa para agendar'); return (location.hash = '#/registro'); }
  if (S.user.role === 'admin') return (location.hash = '#/admin/citas');
  $('#app').innerHTML = `<div class="wrap" style="padding:34px 20px 60px"><div class="title" style="text-align:left"><span class="eyebrow">Reserva</span><h2>Agenda tu cita</h2></div>${bookingHTML()}</div>`;
  paintSummary(); loadSlots();
}

// ================= mis citas =================
async function MyAppts() {
  if (!S.user) { location.hash = '#/login'; return; }
  const list = await api('/api/my/appointments');
  const { bank } = S.pub;
  $('#app').innerHTML = `<div class="wrap" style="padding:34px 20px 60px"><div class="page-h"><h2>Mis citas</h2><a class="btn" href="#/agendar">+ Nueva cita</a></div>
  <div class="bank">💳 <b>Datos para transferir</b><br>${esc(bank.bank)} · ${esc(bank.type)} · <b>${esc(bank.account)}</b> · A nombre de ${esc(bank.holder)}<br><small class="muted">${esc(bank.note || '')}</small></div>
  ${list.length ? list.map((a) => apptCard(a)).join('') : '<div class="card empty">Aún no tienes citas. ¡Reserva la primera! 💅</div>'}</div>`;
}
function apptCard(a) {
  const pend = a.payments.filter((p) => p.status === 'pendiente');
  return `<div class="card appt"><div class="row" style="align-items:flex-start"><div class="big-date"><b>${D(a.date).getDate()}</b>${MONTHS[D(a.date).getMonth()]}<br><small>${fTime(a.time)}</small></div>
    <div><div>${chip(a.status)} ${a.invoice ? `<span class="chip emitida">Factura ${invNo(a.invoice.number)}</span>` : ''}</div>
    <p class="mt" style="margin-top:8px">${a.items.map((i) => esc(i.name)).join(' + ')}</p>
    ${a.promo_title ? `<small class="muted">Promo: ${esc(a.promo_title)} (− ${L(a.discount)})</small><br>` : ''}
    <small class="muted">Pagado ${L(a.paid)} de ${L(a.total)}${pend.length ? ` · ${pend.length} comprobante(s) en revisión` : ''}</small></div></div>
    <div class="acts" style="align-self:center">
      <b class="price">${L(a.total)}</b>
      ${['pendiente', 'confirmada'].includes(a.status) && a.balance > 0 ? `<button class="btn sm" onclick="A.payModal('${a.id}',${a.balance},false)">Subir comprobante</button>` : ''}
      ${['pendiente', 'confirmada'].includes(a.status) ? `<button class="btn bad sm" onclick="A.cancelAppt('${a.id}')">Cancelar</button>` : ''}
    </div></div>`;
}
A.cancelAppt = guard(async (id) => { if (!confirm('¿Cancelar esta cita?')) return; await api(`/api/appointments/${id}/cancel`, 'POST'); toast('Cita cancelada'); route(); });

A.payModal = (id, balance, admin) => {
  const { bank } = S.pub;
  modal(`<h3>${admin ? 'Registrar pago' : 'Subir comprobante'}</h3>
  ${admin ? '' : `<div class="bank">${esc(bank.bank)} · ${esc(bank.type)} · <b>${esc(bank.account)}</b><br>A nombre de ${esc(bank.holder)}</div>`}
  <form onsubmit="A.sendPay(event,'${id}',${admin})">
    ${admin ? `<label>Método</label><select name="method" onchange="document.getElementById('proofbox').style.display=this.value==='transferencia'?'block':'none'"><option value="transferencia">Transferencia</option><option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option></select>` : ''}
    <label>Monto (L)</label><input name="amount" type="number" step="0.01" min="0.01" required value="${balance || ''}">
    <label>Número de referencia / transacción</label><input name="reference" maxlength="100">
    <div id="proofbox"><label>Imagen del depósito</label><input name="proof" type="file" accept="image/*" ${admin ? '' : 'required'}></div>
    <button class="btn mt2" style="width:100%">${admin ? 'Guardar pago' : 'Enviar comprobante'}</button>
    ${admin ? '<small class="muted">Las transferencias quedan por verificar. Efectivo y tarjeta se suman de inmediato.</small>' : ''}
  </form>`);
};
A.sendPay = guard(async (e, id, admin) => {
  e.preventDefault();
  const f = e.target, btn = f.querySelector('button'); btn.disabled = true;
  try {
    const file = f.proof.files[0];
    const body = { amount: f.amount.value, reference: f.reference.value, method: f.method?.value || 'transferencia', proof: file ? await fileToDataUrl(file) : null };
    await api(`/api/appointments/${id}/payments`, 'POST', body);
    toast(admin ? 'Pago registrado' : 'Comprobante enviado, lo revisaremos pronto 💖'); closeModal(); route();
  } finally { btn.disabled = false; }
});
A.viewProof = (id) => modal(`<h3>Comprobante</h3><img class="proof" src="/api/payments/${id}/proof" alt="Comprobante" onerror="this.outerHTML='<p class=muted>No se pudo cargar la imagen</p>'"><a class="btn ghost sm" target="_blank" href="/api/payments/${id}/proof">Abrir en pestaña nueva</a>`, true);

// ================= ADMIN =================
const ADMIN_NAV = [['', '📊', 'Resumen'], ['citas', '📅', 'Citas'], ['horarios', '⏰', 'Horarios'], ['pagos', '💳', 'Pagos'], ['facturas', '🧾', 'Facturación'], ['reportes', '📈', 'Reportes'], ['servicios', '💅', 'Servicios'], ['promos', '🎀', 'Promociones'], ['galeria', '🖼️', 'Nuestro trabajo'], ['clientes', '👩', 'Clientes'], ['ajustes', '⚙️', 'Ajustes']];
async function Admin(sub) {
  if (S.user?.role !== 'admin') { location.hash = '#/login'; return; }
  const view = { '': AdmHome, citas: AdmAppts, horarios: AdmHours, pagos: AdmPayments, facturas: AdmInvoices, reportes: AdmReports, servicios: AdmServices, promos: AdmPromos, galeria: AdmGallery, clientes: AdmClients, ajustes: AdmSettings }[sub];
  if (!view) return (location.hash = '#/admin');
  const badge = { citas: S.badge.requests, pagos: S.badge.pending };
  $('#app').innerHTML = `<div class="admin"><aside class="side">${ADMIN_NAV.map(([k, i, t]) => `<a href="#/admin${k ? '/' + k : ''}" class="${sub === k ? 'on' : ''}"><span>${i}</span>${t}${badge[k] ? `<span class="badge">${badge[k]}</span>` : ''}</a>`).join('')}</aside><div id="adm"><div class="empty">Cargando…</div></div></div>`;
  await view($('#adm'));
  stackTables($('#adm'));
}
function stackTables(root) { // pone data-label en cada celda para mostrar tablas como tarjetas en el celular
  root.querySelectorAll('table.tbl').forEach((t) => {
    const heads = [...t.querySelectorAll('thead th')].map((h) => h.textContent.trim());
    if (!heads.length) return;
    t.classList.add('stack');
    t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => heads[i] && td.setAttribute('data-label', heads[i])));
  });
}
const stat = (label, val, cls = '') => `<div class="card kpi ${cls}"><small>${label}</small><b>${val}</b></div>`;
function barsChart(data, key, label, h) {
  const max = Math.max(1, ...data.map((d) => d[key]));
  return `<div class="bars ${data.length > 16 ? 'dense' : ''}" style="${h ? `height:${h}px` : ''}">${data.map((d) => `<div class="b" title="${esc(label(d))}: ${L(d[key])}"><i style="height:${(d[key] / max) * 100}%"></i><span>${esc(label(d, true))}</span></div>`).join('')}</div>`;
}

// ---- resumen
async function AdmHome(el) {
  const t = todayStr();
  const [r, appts] = await Promise.all([api(`/api/admin/reports?from=${addDays(t, -13)}&to=${t}`), api(`/api/admin/appointments?from=${t}&to=${addDays(t, 14)}`)]);
  const days = Array.from({ length: 14 }, (_, i) => { const d = addDays(t, i - 13); return { date: d, total: r.daily.find((x) => x.date === d)?.total || 0 }; });
  const next = appts.filter((a) => ['pendiente', 'confirmada'].includes(a.status)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).slice(0, 8);
  el.innerHTML = `<div class="page-h"><h2>Hola, ${esc(S.user.name)} ✨</h2><a class="btn" href="#/admin/citas">Ver citas</a></div>
  <div class="grid g4">${stat('Ingresos hoy', L(r.totals.today))}${stat('Ingresos del mes', L(r.totals.month))}${stat('Depósitos por verificar', `${r.totals.pending_count} · ${L(r.totals.pending_amount)}`, 'gold')}${stat('Solicitudes nuevas', r.totals.requests, 'gold')}</div>
  <div class="card mt"><h3>Ingresos · últimos 14 días</h3>${barsChart(days, 'total', (d, s) => (s ? D(d.date).getDate() : fShort(d.date)))}</div>
  <div class="card mt"><h3>Próximas citas</h3>${next.length ? `<div class="scroll"><table class="tbl"><tbody>${next.map((a) => `<tr><td><b>${fShort(a.date)}</b> · ${fTime(a.time)}</td><td>${esc(a.client?.name)}</td><td>${a.items.map((i) => esc(i.name)).join(', ')}</td><td>${chip(a.status)}</td><td class="right">${L(a.total)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Sin citas próximas</p>'}</div>`;
}

// ---- citas
let apptFilter = 'pendiente';
async function AdmAppts(el) {
  const list = await api('/api/admin/appointments' + (apptFilter ? `?status=${apptFilter}` : ''));
  el.innerHTML = `<div class="page-h"><h2>Citas y solicitudes</h2><button class="btn" onclick="A.newAppt()">+ Nueva cita</button></div>
  <div class="tabs">${[['pendiente', 'Solicitudes'], ['confirmada', 'Confirmadas'], ['completada', 'Completadas'], ['cancelada', 'Canceladas'], ['', 'Todas']].map(([k, t]) => `<button class="${apptFilter === k ? 'on' : ''}" onclick="apptFilter='${k}';route()">${t}</button>`).join('')}</div>
  <div class="card scroll">${list.length ? `<table class="tbl"><thead><tr><th>Fecha</th><th>Cliente</th><th>Servicios</th><th>Total</th><th>Pagado</th><th>Estado</th><th></th></tr></thead><tbody>
  ${list.map((a) => `<tr><td><b>${fShort(a.date)}</b><br><small class="muted">${fTime(a.time)}</small></td>
    <td>${esc(a.client?.name)}<br><small class="muted">${esc(a.client?.phone || (a.client?.email?.endsWith('@sin-correo.local') ? '' : a.client?.email) || '')}</small></td>
    <td>${a.items.map((i) => esc(i.name)).join(', ')}${a.notes ? `<br><small class="muted">📝 ${esc(a.notes)}</small>` : ''}</td>
    <td>${L(a.total)}${a.discount ? `<br><small class="muted">promo −${L(a.discount)}</small>` : ''}</td>
    <td>${L(a.paid)}${a.balance > 0 ? `<br><small class="muted">resta ${L(a.balance)}</small>` : ''}${a.payments.some((p) => p.status === 'pendiente') ? '<br><span class="chip pendiente">por verificar</span>' : ''}</td>
    <td>${chip(a.status)}${a.invoice ? `<br><small class="muted">${invNo(a.invoice.number)}</small>` : ''}</td>
    <td><div class="acts">
      ${a.status === 'pendiente' ? `<button class="btn ok sm" onclick="A.setStatus('${a.id}','confirmada')">Aceptar</button>` : ''}
      ${a.status === 'confirmada' ? `<button class="btn ok sm" onclick="A.setStatus('${a.id}','completada')">Completar</button>` : ''}
      ${['pendiente', 'confirmada', 'completada'].includes(a.status) && a.balance > 0 ? `<button class="btn ghost sm" onclick="A.payModal('${a.id}',${a.balance},true)">+ Pago</button>` : ''}
      ${a.status === 'completada' && !a.invoice ? `<button class="btn ghost sm" onclick="A.makeInvoice('${a.id}')">Facturar</button>` : ''}
      ${['pendiente', 'confirmada'].includes(a.status) ? `<button class="btn bad sm" onclick="A.setStatus('${a.id}','cancelada')">Cancelar</button>` : ''}
      ${a.payments.some((p) => p.proof_path) ? `<button class="btn ghost sm" onclick="A.paysModal('${a.id}')">Pagos</button>` : ''}
    </div></td></tr>`).join('')}</tbody></table>` : '<div class="empty">No hay citas aquí 🌸</div>'}</div>`;
  window._appts = list;
}
A.setStatus = guard(async (id, status) => { await api(`/api/admin/appointments/${id}`, 'PATCH', { status }); toast('Actualizado'); route(); });
A.makeInvoice = guard(async (id) => { await api(`/api/admin/appointments/${id}/invoice`, 'POST'); toast('Factura creada'); route(); });
A.paysModal = (id) => {
  const a = window._appts.find((x) => x.id === id);
  modal(`<h3>Pagos de la cita</h3>${a.payments.map((p) => `<div class="row" style="padding:10px 0;border-bottom:1px solid var(--line)"><div class="grow"><b>${L(p.amount)}</b> · ${p.method} ${chip(p.status)}<br><small class="muted">${fShort(p.paid_on)} ${p.reference ? '· ref ' + esc(p.reference) : ''}</small></div>${p.proof_path ? `<button class="btn ghost sm" onclick="A.viewProof('${p.id}')">Ver imagen</button>` : ''}
    ${p.status === 'pendiente' ? `<button class="btn ok sm" onclick="A.verify('${p.id}')">Depósito verificado</button>` : ''}</div>`).join('')}`);
};
A.newAppt = guard(async (preselect) => {
  const clients = await api('/api/admin/clients');
  Object.assign(bk, { sel: new Set(), promo: '', date: '', time: '', notes: '', client: typeof preselect === 'string' ? preselect : '' });
  modal(`<h3>Nueva cita</h3><div style="margin-top:12px">${bookingHTML(clients)}</div>`, true);
  $('.modal .book').style.gridTemplateColumns = '1fr'; $('.modal .summary').style.position = 'static';
  paintSummary(); loadSlots();
});

// ---- pagos
let payFilter = 'pendiente';
async function AdmPayments(el) {
  const list = await api('/api/admin/payments?status=' + payFilter);
  el.innerHTML = `<div class="page-h"><h2>Pagos y depósitos</h2></div>
  <div class="tabs">${[['pendiente', 'Por verificar'], ['verificado', 'Verificados'], ['rechazado', 'Rechazados']].map(([k, t]) => `<button class="${payFilter === k ? 'on' : ''}" onclick="payFilter='${k}';route()">${t}</button>`).join('')}</div>
  <div class="card scroll">${list.length ? `<table class="tbl"><thead><tr><th>Recibido</th><th>Cliente</th><th>Cita</th><th>Método</th><th>Monto</th><th>Referencia</th><th></th></tr></thead><tbody>
  ${list.map((p) => `<tr><td>${fShort(p.paid_on)}</td><td>${esc(p.appointment?.client?.name)}</td><td>${p.appointment ? fShort(p.appointment.date) + ' · ' + L(p.appointment.total) : ''}</td><td>${p.method}</td><td><b>${L(p.amount)}</b></td><td>${esc(p.reference || '—')}</td>
  <td><div class="acts">${p.proof_path ? `<button class="btn ghost sm" onclick="A.viewProof('${p.id}')">Ver imagen</button>` : ''}
  ${p.status === 'pendiente' ? `<button class="btn ok sm" onclick="A.verify('${p.id}')">✓ Depósito verificado</button><button class="btn bad sm" onclick="A.reject('${p.id}')">Rechazar</button>` : chip(p.status)}</div></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Nada por aquí 🌸</div>'}</div>`;
}
A.verify = guard(async (id) => { await api(`/api/admin/payments/${id}/verify`, 'POST'); toast('Depósito verificado y sumado a los ingresos ✨'); route(); });
A.reject = guard(async (id) => { if (!confirm('¿Rechazar este depósito?')) return; await api(`/api/admin/payments/${id}/reject`, 'POST'); toast('Depósito rechazado'); route(); });

// ---- facturación
let invRange = { from: todayStr().slice(0, 8) + '01', to: todayStr() };
async function AdmInvoices(el) {
  const list = await api(`/api/admin/invoices?from=${invRange.from}&to=${invRange.to}`);
  window._inv = list;
  const valid = list.filter((i) => i.status === 'emitida');
  el.innerHTML = `<div class="page-h"><h2>Facturación</h2>${rangeInputs('invRange')}</div>
  <div class="grid g3">${stat('Facturas emitidas', valid.length)}${stat('Total facturado', L(valid.reduce((s, i) => s + Number(i.total), 0)))}${stat('Cobrado', L(valid.reduce((s, i) => s + i.paid, 0)), 'gold')}</div>
  <div class="card mt scroll">${list.length ? `<table class="tbl"><thead><tr><th>N°</th><th>Fecha</th><th>Cliente</th><th>Total</th><th>Cobrado</th><th>Estado</th><th></th></tr></thead><tbody>
  ${list.map((i) => `<tr><td><b>${invNo(i.number)}</b></td><td>${fShort(i.issued_on)}</td><td>${esc(i.client_name)}</td><td>${L(i.total)}</td><td>${L(i.paid)}</td><td>${chip(i.status)}</td>
  <td><div class="acts"><button class="btn ghost sm" onclick="A.showInvoice('${i.id}')">Ver / imprimir</button>${i.status === 'emitida' ? `<button class="btn bad sm" onclick="A.voidInvoice('${i.id}')">Anular</button>` : ''}</div></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Sin facturas en este rango</div>'}</div>`;
}
function rangeInputs(v) {
  return `<div class="row"><input type="date" style="width:auto" value="${window[v].from}" onchange="${v}.from=this.value;route()"><span>→</span><input type="date" style="width:auto" value="${window[v].to}" onchange="${v}.to=this.value;route()"></div>`;
}
window.invRange = invRange;
A.showInvoice = (id) => {
  const i = window._inv.find((x) => x.id === id), b = S.pub.business;
  modal(`<div id="print-area" class="invoice"><div class="head"><div><img class="lg" src="/img/logo.png" alt=""><br><small class="muted">${esc(b?.address || '')} ${b?.phone ? '· ' + esc(b.phone) : ''}</small></div>
    <div class="right"><h3>FACTURA</h3><b>${invNo(i.number)}</b><br><small>${fDate(i.issued_on)}</small>${i.status === 'anulada' ? '<br><b style="color:var(--bad)">ANULADA</b>' : ''}</div></div>
    <p><b>Cliente:</b> ${esc(i.client_name)}</p>
    <table class="mt"><thead><tr><th>Servicio</th><th class="r">Precio</th></tr></thead><tbody>${i.items.map((x) => `<tr><td>${esc(x.name)}</td><td class="r">${L(x.price)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td class="r">Subtotal</td><td class="r">${L(i.subtotal)}</td></tr>${Number(i.discount) ? `<tr><td class="r">Descuento</td><td class="r">− ${L(i.discount)}</td></tr>` : ''}<tr><td class="r"><b>Total</b></td><td class="r"><b>${L(i.total)}</b></td></tr><tr><td class="r">Pagado</td><td class="r">${L(i.paid)}</td></tr></tfoot></table>
    <p class="center muted mt2">¡Gracias por visitarnos! 💅</p></div>
    <button class="btn mt no-print" onclick="window.print()">Imprimir / guardar PDF</button>`, true);
};
A.voidInvoice = guard(async (id) => { if (!confirm('¿Anular esta factura?')) return; await api(`/api/admin/invoices/${id}/void`, 'POST'); toast('Factura anulada'); route(); });

// ---- reportes
let repRange = { from: todayStr().slice(0, 8) + '01', to: todayStr() };
window.repRange = repRange;
async function AdmReports(el) {
  const r = await api(`/api/admin/reports?from=${repRange.from}&to=${repRange.to}`), t = r.totals;
  const maxS = Math.max(1, ...r.byService.map((s) => s.total));
  const t0 = todayStr();
  const quick = [['Hoy', t0, t0], ['7 días', addDays(t0, -6), t0], ['Este mes', t0.slice(0, 8) + '01', t0], ['Este año', t0.slice(0, 5) + '01-01', t0]];
  el.innerHTML = `<div class="page-h"><h2>Reportes</h2>${rangeInputs('repRange')}</div>
  <div class="tabs">${quick.map(([n, f, to]) => `<button class="${repRange.from === f && repRange.to === to ? 'on' : ''}" onclick="repRange.from='${f}';repRange.to='${to}';route()">${n}</button>`).join('')}</div>
  <div class="grid g4">${stat('Ingresos del período', L(t.income))}${stat('Facturado', `${L(t.invoiced)}`, 'gold')}${stat('Citas completadas', `${t.completed} / ${t.appointments}`)}${stat('Ticket promedio', L(t.avg_ticket), 'gold')}</div>
  <div class="card mt"><div class="row"><h3 class="grow">Ingresos por día</h3><button class="btn ghost sm" onclick="A.csv()">Descargar CSV</button></div>
    ${r.daily.length ? barsChart(r.daily, 'total', (d, s) => (s ? D(d.date).getDate() : fShort(d.date))) : '<div class="empty">Sin ingresos verificados en este rango</div>'}
    ${r.daily.length ? `<div class="scroll mt"><table class="tbl"><thead><tr><th>Día</th><th>Pagos</th><th class="right">Ingreso</th></tr></thead><tbody>${r.daily.slice().reverse().map((d) => `<tr><td>${fDate(d.date)}</td><td>${d.count}</td><td class="right"><b>${L(d.total)}</b></td></tr>`).join('')}</tbody></table></div>` : ''}</div>
  <div class="card mt"><h3>Ingresos por mes · ${r.to.slice(0, 4)}</h3>${barsChart(r.monthly, 'total', (m, s) => MONTHS[+m.month.slice(5) - 1] + (s ? '' : ''), 190)}
    <div class="scroll mt"><table class="tbl"><tbody><tr>${r.monthly.map((m) => `<td class="center"><small class="muted">${MONTHS[+m.month.slice(5) - 1]}</small><br><b>${L(m.total).replace('L ', '')}</b></td>`).join('')}</tr></tbody></table></div></div>
  <div class="grid g2 mt"><div class="card"><h3>Servicios más vendidos</h3>${r.byService.length ? r.byService.map((s) => `<div class="bar-h"><span>${esc(s.name)} <small class="muted">×${s.count}</small></span><div class="t"><i style="width:${(s.total / maxS) * 100}%"></i></div><b class="right">${L(s.total)}</b></div>`).join('') : '<p class="muted">Sin datos</p>'}</div>
  <div class="card"><h3>Por método de pago</h3>${Object.keys(r.byMethod).length ? Object.entries(r.byMethod).map(([m, v]) => `<div class="line row" style="justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)"><span style="text-transform:capitalize">${m}</span><b>${L(v)}</b></div>`).join('') : '<p class="muted">Sin datos</p>'}</div></div>`;
  window._rep = r;
}
A.csv = () => {
  const rows = [['Fecha', 'Pagos', 'Ingreso'], ...window._rep.daily.map((d) => [d.date, d.count, d.total])];
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' })); a.download = `ingresos_${window._rep.from}_${window._rep.to}.csv`; a.click();
};

// ---- servicios (precios editables)
async function AdmServices(el) {
  const list = await api('/api/admin/services');
  window._svc = list;
  const cats = [...new Set(list.map((s) => s.category))];
  el.innerHTML = `<div class="page-h"><h2>Servicios y precios</h2><button class="btn" onclick="A.svcModal()">+ Nuevo servicio</button></div>
  <p class="muted" style="margin:-8px 0 14px">Cambia el precio directamente y presiona Enter o sal del campo para guardar.</p>
  ${cats.map((c) => `<div class="card scroll mt"><h3 style="color:var(--rose-d)">${esc(c)}</h3><table class="tbl"><tbody>${list.filter((s) => s.category === c).map((s) => `<tr style="${s.active ? '' : 'opacity:.5'}">
    <td><b>${esc(s.name)}</b><br><small class="muted">${s.duration_min} min ${s.active ? '' : '· oculto'}</small></td>
    <td class="right"><input class="inline-price" type="number" min="0" step="0.01" value="${Number(s.price)}" onchange="A.setPrice('${s.id}',this)"></td>
    <td class="right"><div class="acts" style="justify-content:flex-end"><button class="btn ghost sm" onclick="A.svcModal('${s.id}')">Editar</button><button class="btn ghost sm" onclick="A.toggleSvcActive('${s.id}',${!s.active})">${s.active ? 'Desactivar' : 'Activar'}</button><button class="btn bad sm" onclick="A.delSvc('${s.id}')">Eliminar</button></div></td></tr>`).join('')}</tbody></table></div>`).join('')}`;
}
A.setPrice = guard(async (id, input) => {
  const s = window._svc.find((x) => x.id === id);
  await api(`/api/admin/services/${id}`, 'PUT', { ...s, price: input.value }); s.price = input.value; toast(`Precio actualizado: ${L(input.value)}`);
});
A.toggleSvcActive = guard(async (id, active) => { await api(`/api/admin/services/${id}/active`, 'PATCH', { active }); S.pub = await api('/api/public'); toast(active ? 'Servicio visible' : 'Servicio oculto para clientes'); route(); });
A.delSvc = guard(async (id) => {
  const s = window._svc.find((x) => x.id === id);
  if (!confirm(`¿Eliminar "${s.name}" para siempre?\nLas citas y facturas anteriores no se alteran. Las promos solo de este servicio también se eliminan.\n(Si solo quieres ocultarlo, usa Desactivar.)`)) return;
  await api(`/api/admin/services/${id}`, 'DELETE'); S.pub = await api('/api/public'); toast('Servicio eliminado'); route();
});
A.svcModal = (id) => {
  const s = id ? window._svc.find((x) => x.id === id) : { category: 'Uñas acrílicas', name: '', description: '', price: '', duration_min: 60, active: true, sort: window._svc.length + 1 };
  const cats = [...new Set(window._svc.map((x) => x.category))];
  modal(`<h3>${id ? 'Editar' : 'Nuevo'} servicio</h3><form onsubmit="A.saveSvc(event,'${id || ''}')">
    <label>Nombre</label><input name="name" required value="${esc(s.name)}">
    <label>Categoría</label><input name="category" list="cats" required value="${esc(s.category)}"><datalist id="cats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
    <label>Descripción</label><textarea name="description" rows="2">${esc(s.description || '')}</textarea>
    <div class="grid g2" style="gap:12px"><div><label>Precio (L)</label><input name="price" type="number" step="0.01" min="0" required value="${s.price}"></div><div><label>Duración (min)</label><input name="duration_min" type="number" min="15" step="5" required value="${s.duration_min}"></div></div>
    <label class="check" style="margin-top:14px"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Visible para clientes</label>
    <button class="btn mt" style="width:100%">Guardar</button></form>`);
};
A.saveSvc = guard(async (e, id) => {
  e.preventDefault(); const f = e.target;
  const body = { name: f.name.value, category: f.category.value, description: f.description.value, price: f.price.value, duration_min: f.duration_min.value, active: f.active.checked, sort: id ? window._svc.find((x) => x.id === id).sort : window._svc.length + 1 };
  await api(id ? `/api/admin/services/${id}` : '/api/admin/services', id ? 'PUT' : 'POST', body);
  S.pub = await api('/api/public'); toast('Servicio guardado'); closeModal(); route();
});

// ---- promociones
async function AdmPromos(el) {
  const [list, svcs] = await Promise.all([api('/api/admin/promos'), api('/api/admin/services')]);
  window._promos = list; window._svc = svcs;
  el.innerHTML = `<div class="page-h"><h2>Promociones y ofertas</h2><button class="btn" onclick="A.promoModal()">+ Nueva promo</button></div>
  <div class="grid g2">${list.map((p) => `<div class="card promo"><span class="tag">${p.active ? 'ACTIVA' : 'PAUSADA'}</span><b>${discountLabel(p)}</b><h3 style="font-size:1.25rem">${esc(p.title)}</h3><p class="muted">${esc(p.description || '')}</p>
    <small class="muted">${p.service_id ? 'Solo: ' + esc(svcs.find((s) => s.id === p.service_id)?.name || '—') : 'Toda la cita'} ${p.starts_on || p.ends_on ? '· ' + (p.starts_on ? fShort(p.starts_on) : '…') + ' → ' + (p.ends_on ? fShort(p.ends_on) : '…') : ''}</small>
    <div class="acts mt"><button class="btn ghost sm" onclick="A.promoModal('${p.id}')">Editar</button><button class="btn ghost sm" onclick="A.togglePromo('${p.id}',${!p.active})">${p.active ? 'Pausar' : 'Activar'}</button><button class="btn bad sm" onclick="A.delPromo('${p.id}')">Eliminar</button></div></div>`).join('') || '<div class="card empty">Crea tu primera promoción 🎀</div>'}</div>`;
}
A.togglePromo = guard(async (id, active) => { await api(`/api/admin/promos/${id}/active`, 'PATCH', { active }); S.pub = await api('/api/public'); toast(active ? 'Promoción activa' : 'Promoción pausada'); route(); });
A.promoModal = (id) => {
  const p = id ? window._promos.find((x) => x.id === id) : { title: '', description: '', discount_type: 'percent', discount_value: 10, service_id: '', starts_on: '', ends_on: '', active: true };
  modal(`<h3>${id ? 'Editar' : 'Nueva'} promoción</h3><form onsubmit="A.savePromo(event,'${id || ''}')">
    <label>Título</label><input name="title" required value="${esc(p.title)}">
    <label>Descripción</label><textarea name="description" rows="2">${esc(p.description || '')}</textarea>
    <div class="grid g2" style="gap:12px"><div><label>Tipo</label><select name="discount_type"><option value="percent" ${p.discount_type === 'percent' ? 'selected' : ''}>Porcentaje %</option><option value="amount" ${p.discount_type === 'amount' ? 'selected' : ''}>Monto fijo L</option></select></div><div><label>Valor</label><input name="discount_value" type="number" step="0.01" min="0.01" required value="${p.discount_value}"></div></div>
    <label>Aplica a</label><select name="service_id"><option value="">Toda la cita</option>${window._svc.map((s) => `<option value="${s.id}" ${p.service_id === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
    <div class="grid g2" style="gap:12px"><div><label>Desde</label><input type="date" name="starts_on" value="${p.starts_on || ''}"></div><div><label>Hasta</label><input type="date" name="ends_on" value="${p.ends_on || ''}"></div></div>
    <label class="check" style="margin-top:14px"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> Promoción activa</label>
    <button class="btn mt" style="width:100%">Guardar</button></form>`);
};
A.savePromo = guard(async (e, id) => {
  e.preventDefault(); const f = e.target;
  const body = Object.fromEntries(['title', 'description', 'discount_type', 'discount_value', 'service_id', 'starts_on', 'ends_on'].map((k) => [k, f[k].value])); body.active = f.active.checked;
  await api(id ? `/api/admin/promos/${id}` : '/api/admin/promos', id ? 'PUT' : 'POST', body);
  S.pub = await api('/api/public'); toast('Promoción guardada'); closeModal(); route();
});
A.delPromo = guard(async (id) => { if (!confirm('¿Eliminar promoción?')) return; await api(`/api/admin/promos/${id}`, 'DELETE'); S.pub = await api('/api/public'); route(); });

// ---- galería "Nuestro trabajo"
async function AdmGallery(el) {
  const list = await api('/api/admin/gallery');
  window._gal = list;
  el.innerHTML = `<div class="page-h"><h2>Nuestro trabajo</h2><button class="btn" onclick="A.workModal()">+ Agregar diseño</button></div>
  <p class="muted" style="margin:-8px 0 14px">Estas fotos pasan solas en un carrusel en la página de inicio. Sube tus mejores diseños, por ejemplo “Diseño navideño”.</p>
  <div class="grid g3">${list.map((g) => `<div class="card" style="padding:12px;${g.active ? '' : 'opacity:.55'}"><img src="${esc(g.url)}" alt="" style="width:100%;aspect-ratio:4/5;object-fit:cover;border-radius:12px">
    <h3 style="font-size:1.25rem;margin:10px 0 2px">${esc(g.title)} ${g.active ? '' : '<span class="chip cancelada">oculto</span>'}</h3><p class="muted" style="font-size:.85rem">${esc(g.description || '')}</p>
    <div class="acts mt"><button class="btn ghost sm" onclick="A.workModal('${g.id}')">Editar</button><button class="btn ghost sm" onclick="A.toggleWork('${g.id}',${!g.active})">${g.active ? 'Ocultar' : 'Mostrar'}</button><button class="btn bad sm" onclick="A.delWork('${g.id}')">Eliminar</button></div></div>`).join('') || '<div class="card empty" style="grid-column:1/-1">Aún no hay fotos. ¡Agrega tu primer diseño! 💅</div>'}</div>`;
}
A.workModal = (id) => {
  const g = id ? window._gal.find((x) => x.id === id) : { title: '', description: '' };
  modal(`<h3>${id ? 'Editar' : 'Agregar'} diseño</h3><form onsubmit="A.saveWork(event,'${id || ''}')">
    <label>Foto ${id ? '(deja vacío para conservar la actual)' : ''}</label><input type="file" name="image" accept="image/*" ${id ? '' : 'required'} onchange="A.previewWork(this)">
    <img id="wpreview" class="proof" style="max-height:240px;width:auto;${id ? '' : 'display:none'}" src="${id ? esc(g.url) : ''}" alt="">
    <label>Título</label><input name="title" required maxlength="100" placeholder="Diseño navideño" value="${esc(g.title)}">
    <label>Descripción</label><textarea name="description" rows="3" maxlength="400" placeholder="Rojo cereza con detalles dorados y copos de nieve…">${esc(g.description || '')}</textarea>
    <button class="btn mt2" style="width:100%">Guardar</button></form>`);
};
A.previewWork = (inp) => { const f = inp.files[0], p = $('#wpreview'); if (f) { p.src = URL.createObjectURL(f); p.style.display = 'block'; } };
A.saveWork = guard(async (e, id) => {
  e.preventDefault(); const f = e.target, btn = f.querySelector('button'); btn.disabled = true;
  try {
    const file = f.image.files[0];
    const body = { title: f.title.value, description: f.description.value, image: file ? await fileToDataUrl(file) : undefined };
    await api(id ? `/api/admin/gallery/${id}` : '/api/admin/gallery', id ? 'PUT' : 'POST', body);
    S.pub = await api('/api/public'); toast('Diseño guardado ✨'); closeModal(); route();
  } finally { btn.disabled = false; }
});
A.toggleWork = guard(async (id, active) => { await api(`/api/admin/gallery/${id}/active`, 'PATCH', { active }); S.pub = await api('/api/public'); route(); });
A.delWork = guard(async (id) => { if (!confirm('¿Eliminar este diseño y su foto?')) return; await api(`/api/admin/gallery/${id}`, 'DELETE'); S.pub = await api('/api/public'); toast('Eliminado'); route(); });

// ---- clientes
async function AdmClients(el) {
  const list = await api('/api/admin/clients');
  window._clients = list;
  el.innerHTML = `<div class="page-h"><h2>Clientes</h2><span class="muted">${list.length} registrados</span><button class="btn" onclick="A.clientModal()">+ Registrar cliente</button></div><div class="card scroll">${list.length ? `<table class="tbl"><thead><tr><th>Nombre</th><th>Correo</th><th>Teléfono</th><th>Visitas</th><th class="right">Total gastado</th><th></th></tr></thead><tbody>${list.map((c) => `<tr><td><b>${esc(c.name)}</b>${c.can_login ? '' : '<br><small class="muted">sin acceso a la web</small>'}</td><td>${esc(c.email || '—')}</td><td>${c.phone ? `<a href="https://wa.me/${esc(c.phone.replace(/\D/g, ''))}" target="_blank">${esc(c.phone)}</a>` : '—'}</td><td>${c.visits}</td><td class="right">${L(c.spent)}</td><td class="right"><button class="btn ghost sm" onclick="A.clientModal('${c.id}')">Editar</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Aún no hay clientes registrados</div>'}</div>`;
}
A.clientModal = (id, fromAppt) => {
  const c = id ? window._clients.find((x) => x.id === id) : { name: '', phone: '', email: '', can_login: false };
  modal(`<h3>${id ? 'Editar' : 'Registrar'} cliente</h3>
  <p class="muted">${id ? '' : 'Nombre y teléfono bastan para agendarle citas. El correo y la contraseña son opcionales: sirven si quieres que también entre a la página.'}</p>
  <form onsubmit="A.saveClient(event,'${id || ''}',${!!fromAppt})">
    <label>Nombre completo</label><input name="name" required maxlength="100" value="${esc(c.name)}">
    <label>Teléfono / WhatsApp</label><input name="phone" type="tel" value="${esc(c.phone || '')}" placeholder="+504 9999-9999">
    <label>Correo (opcional)</label><input name="email" type="email" value="${esc(c.email || '')}">
    <label>${id ? 'Nueva contraseña (déjala vacía para no cambiarla)' : 'Contraseña (opcional)'}</label><input name="password" type="text" minlength="6" autocomplete="off" placeholder="Mínimo 6 caracteres">
    <button class="btn mt2" style="width:100%">Guardar</button></form>`);
};
A.saveClient = guard(async (e, id, fromAppt) => {
  e.preventDefault(); const f = e.target;
  const body = { name: f.name.value, phone: f.phone.value, email: f.email.value, password: f.password.value };
  const r = await api(id ? `/api/admin/clients/${id}` : '/api/admin/clients', id ? 'PUT' : 'POST', body);
  toast(id ? 'Cliente actualizado' : 'Cliente registrado ✨'); closeModal();
  if (fromAppt) A.newAppt(r.id); else route();
});

// ---- horarios: habilitar / bloquear por día
let hrDate = todayStr();
async function AdmHours(el) {
  const [day, overrides] = await Promise.all([api(`/api/admin/day?date=${hrDate}`), api('/api/admin/overrides')]);
  window._day = day;
  const free = day.slots.filter((s) => s.state === 'free').length;
  const upcoming = Array.from({ length: 10 }, (_, i) => addDays(todayStr(), i));
  el.innerHTML = `<div class="page-h"><h2>Horarios disponibles</h2><input type="date" style="width:auto" min="${todayStr()}" value="${hrDate}" onchange="hrDate=this.value;route()"></div>
  <p class="muted" style="margin:-8px 0 14px">Los clientes solo pueden reservar en las horas habilitadas. Toca una hora para bloquearla o habilitarla; se guarda al instante.</p>
  <div class="tabs">${upcoming.map((d) => { const ov = overrides.find((o) => o.date === d); return `<button class="${d === hrDate ? 'on' : ''}" onclick="hrDate='${d}';route()">${fShort(d)}${ov ? (ov.closed ? ' ⛔' : ' ✎') : ''}</button>`; }).join('')}</div>
  <div class="card"><div class="row"><div class="grow"><h3 style="margin:0">${fDate(hrDate)}</h3>
      <small class="muted">${day.closed ? 'Día cerrado' : `${fTime(day.open)} – ${fTime(day.close)} · ${free} horas libres`}${day.custom ? ' · horario personalizado' : ''}</small></div>
    ${day.closed ? `<button class="btn ok sm" onclick="A.openDay()">Abrir este día</button>` : `<button class="btn bad sm" onclick="A.closeDay()">Cerrar todo el día</button>`}
    ${day.custom ? `<button class="btn ghost sm" onclick="A.resetDay()">Volver al horario normal</button>` : ''}</div>
  ${day.closed ? `<div class="empty">Este día no se puede reservar${day.weeklyClosed && !day.custom ? ' (cerrado por el horario semanal)' : ''}. Pulsa <b>Abrir este día</b> para habilitar horas.</div>` : `
    <div class="slots mt">${day.slots.map((s) => `<button class="slot ${s.state}" ${s.state === 'booked' ? 'disabled' : ''} title="${s.state === 'booked' ? 'Reservada: ' + esc(s.who || '') : ''}" onclick="A.toggleSlot('${s.time}')">${fTime(s.time)}<small style="display:block;font-size:.65rem">${s.state === 'free' ? 'disponible' : s.state === 'blocked' ? 'bloqueada' : esc((s.who || 'reservada').split(' ')[0])}</small></button>`).join('')}</div>
    <div class="row mt2"><button class="btn ghost sm" onclick="A.bulkSlots(true)">Bloquear todas</button><button class="btn ghost sm" onclick="A.bulkSlots(false)">Habilitar todas</button></div>
    <form class="row mt" onsubmit="A.saveRange(event)"><label style="margin:0">Horario de este día</label><input type="time" name="open" style="width:auto" value="${day.open}"><span>→</span><input type="time" name="close" style="width:auto" value="${day.close}"><button class="btn sm">Aplicar</button></form>`}</div>
  <p class="muted mt"><small>Leyenda: ⛔ día cerrado · ✎ horario personalizado. El horario semanal se cambia en Ajustes.</small></p>`;
}
const saveDay = guard(async (patch) => {
  const d = window._day;
  const cur = { date: hrDate, closed: d.closed, open: d.custom || patch.open ? d.open : null, close: d.custom || patch.close ? d.close : null, blocked: d.slots.filter((s) => s.state === 'blocked').map((s) => s.time) };
  await api('/api/admin/day', 'PUT', { ...cur, ...patch }); route();
});
A.toggleSlot = (t) => { const b = new Set(window._day.slots.filter((s) => s.state === 'blocked').map((s) => s.time)); b.has(t) ? b.delete(t) : b.add(t); saveDay({ blocked: [...b] }); };
A.bulkSlots = (block) => saveDay({ blocked: block ? window._day.slots.filter((s) => s.state !== 'booked').map((s) => s.time) : [] });
A.closeDay = () => { if (confirm('¿Cerrar todo el día? Las citas ya reservadas se mantienen.')) saveDay({ closed: true, blocked: [] }); };
A.openDay = () => saveDay({ closed: false, open: window._day.open, close: window._day.close, blocked: [] });
A.saveRange = (e) => { e.preventDefault(); saveDay({ open: e.target.open.value, close: e.target.close.value, blocked: [] }); };
A.resetDay = guard(async () => { await api(`/api/admin/day?date=${hrDate}`, 'DELETE'); route(); });

// ---- ajustes
async function AdmSettings(el) {
  const s = await api('/api/admin/settings'); const { business: b, bank, hours: h } = s;
  const days = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  el.innerHTML = `<div class="page-h"><h2>Ajustes</h2></div><div class="grid g2">
  <form class="card" onsubmit="A.saveSet(event,'bank')"><h3>Cuenta para transferencias</h3><p class="muted">Se muestra a los clientes al subir su comprobante.</p>
    <label>Banco</label><input name="bank" value="${esc(bank.bank)}"><label>Tipo de cuenta</label><input name="type" value="${esc(bank.type)}"><label>Número de cuenta</label><input name="account" value="${esc(bank.account)}"><label>A nombre de</label><input name="holder" value="${esc(bank.holder)}"><label>Nota</label><input name="note" value="${esc(bank.note || '')}"><button class="btn mt">Guardar</button></form>
  <form class="card" onsubmit="A.saveSet(event,'business')"><h3>Datos del negocio</h3>
    <p class="muted">Esto aparece en la página <b>Contáctanos</b> y en el pie de página.</p>
    <label>Nombre del negocio</label><input name="name" value="${esc(b.name)}"><label>Persona de contacto</label><input name="contact_name" value="${esc(b.contact_name || '')}"><label>Teléfono / WhatsApp</label><input name="phone" value="${esc(b.phone || '')}" placeholder="+504 9999-9999"><label>Correo</label><input name="email" type="email" value="${esc(b.email || '')}"><label>Dirección</label><input name="address" value="${esc(b.address || '')}"><label>Instagram</label><input name="instagram" value="${esc(b.instagram || '')}" placeholder="@monsesnailstudio"><label>Facebook</label><input name="facebook" value="${esc(b.facebook || '')}"><label>Mensaje de bienvenida (opcional)</label><textarea name="about" rows="2" maxlength="400">${esc(b.about || '')}</textarea><button class="btn mt">Guardar</button></form>
  <form class="card" onsubmit="A.saveSet(event,'hours')"><h3>Horario de atención</h3>
    <div class="grid g2" style="gap:12px"><div><label>Abre</label><input type="time" name="open" value="${h.open}"></div><div><label>Cierra</label><input type="time" name="close" value="${h.close}"></div></div>
    <label>Intervalo entre citas</label><select name="slot">${[15, 30, 60].map((m) => `<option value="${m}" ${h.slot === m ? 'selected' : ''}>${m} min</option>`).join('')}</select>
    <label>Días cerrados</label><div class="row">${days.map((d, i) => `<label class="check" style="margin:0;padding:6px 12px"><input type="checkbox" name="closed" value="${i}" ${h.closed_days.includes(i) ? 'checked' : ''}>${d}</label>`).join('')}</div><button class="btn mt">Guardar</button></form></div>`;
}
A.saveSet = guard(async (e, key) => {
  e.preventDefault(); const f = e.target; let body;
  if (key === 'hours') body = { open: f.open.value, close: f.close.value, slot: +f.slot.value, closed_days: [...f.querySelectorAll('[name=closed]:checked')].map((x) => +x.value) };
  else body = Object.fromEntries([...new FormData(f)]);
  await api(`/api/admin/settings/${key}`, 'PUT', body); S.pub = await api('/api/public'); toast('Guardado ✨');
});

window.route = route; window.apptFilter = apptFilter; window.payFilter = payFilter;
boot();
