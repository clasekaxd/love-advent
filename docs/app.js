import { firebaseConfig } from './firebase-config.js';
import { days, dayLabel, mediaBlob, nextRefresh } from './advent.js';
import { createEditor } from './editor.js';
import { createEventEditor } from './event-editor.js';
import { elapsedRelationship, remainingTime } from './events.js';

const byId = (id) => document.getElementById(id);
const views = ['login', 'welcome', 'calendar', 'editor', 'event-cover'];
const loginForm = byId('login-form');
const loginButton = loginForm.querySelector('button');
const loginStatus = byId('login-status');
const calendarStatus = byId('calendar-status');
const envelopes = byId('envelopes');
const letterDialog = byId('letter-dialog');
const garden = byId('garden-blooms');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const buttons = new Map();

let api;
let identity;
let sessionVersion = 0;
let activeView;
let clockOffset = 0;
let connected = false;
let timer;
let timing = {};
let readDays = new Set();
let available = new Set();
let pendingDays = new Set();
let refreshVersion = 0;
let letterVersion = 0;
let subscriptions = [];
let eventTimer;
let countdownTimer;
let coverTimer;
let releasedEvents = {};
let readEvents = new Set();
let eventPollBusy = false;
let coverId;
let coverPreview = false;
let coverDismissed = false;
const objectUrls = new Set();

const editor = createEditor({
  getApi: () => api,
  canEdit: () => identity?.role === 'admin',
  showLetter,
  onPublished: () => refreshCalendar(),
});

const eventEditor = createEventEditor({
  getApi: () => api,
  showLetter,
  onPublished: () => refreshEvents(),
});

function showView(name, focus = true) {
  if (activeView === 'event-cover' && name !== 'event-cover') {
    clearInterval(coverTimer);
    coverTimer = undefined;
    if (coverPreview) {
      byId('event-cover-title').textContent = '';
      byId('event-cover-body').textContent = '';
      byId('relationship-time').textContent = '';
      coverPreview = false;
    }
  }
  if (activeView === 'editor' && name !== 'editor') editor.reset();
  for (const view of views) byId(`${view}-view`).hidden = view !== name;
  activeView = name;
  byId('editor-link').textContent = name === 'editor' ? 'Volver al calendario' : 'Editor';
  if (focus) {
    document.querySelector(`#${name}-view h1`).focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  if (name === 'calendar') {
    renderCalendar();
    refreshCalendar();
  }
}

function clearLetter() {
  letterVersion++;
  if (letterDialog.open) letterDialog.close();
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls.clear();
  byId('letter-title').textContent = '';
  byId('letter-body').textContent = '';
  byId('letter-voucher').querySelector('p').textContent = '';
  byId('letter-files').replaceChildren();
  byId('letter-status').textContent = '';
  byId('event-countdown').hidden = true;
  byId('event-countdown').textContent = '';
  letterDialog.classList.remove('event-night-letter');
  clearInterval(countdownTimer);
}

function resetSession() {
  identity = undefined;
  subscriptions.forEach((unsubscribe) => unsubscribe());
  subscriptions = [];
  clearTimeout(timer);
  clearTimeout(eventTimer);
  clearInterval(countdownTimer);
  clearInterval(coverTimer);
  coverTimer = undefined;
  releasedEvents = {};
  readEvents = new Set();
  eventPollBusy = false;
  coverId = undefined;
  coverPreview = false;
  coverDismissed = false;
  renderCoverControl();
  byId('event-cover-title').textContent = '';
  byId('event-cover-body').textContent = '';
  byId('relationship-time').textContent = '';
  byId('event-envelopes').replaceChildren();
  byId('event-envelopes').hidden = true;
  eventEditor.reset();
  refreshVersion++;
  timing = {};
  clockOffset = 0;
  connected = false;
  available = new Set();
  pendingDays = new Set();
  readDays = new Set();
  clearLetter();
  editor.reset();
  byId('logout').hidden = byId('editor-link').hidden = true;
  for (const id of ['welcome-title', 'welcome-letter', 'open-gift', 'calendar-title', 'dedication', 'calendar-status', 'calendar-announcement']) {
    byId(id).replaceChildren();
  }
  garden.replaceChildren();
  renderCalendar();
  document.title = 'Love Advent';
}

function storageKey(uid) {
  return `love-advent:2026:${uid}:read`;
}

function restoreRead(uid) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey(uid)) || '[]');
    return new Set(days.filter((day) => saved.includes(day)));
  } catch {
    return new Set();
  }
}

function attachWelcome(welcome) {
  byId('welcome-title').textContent = welcome.title;
  byId('calendar-title').textContent = welcome.title;
  byId('open-gift').textContent = welcome.button;
  byId('dedication').textContent = welcome.dedication;
  byId('welcome-letter').replaceChildren(...welcome.paragraphs.map((text) => {
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    return paragraph;
  }));
  document.title = welcome.title;
}

async function changeSession(user) {
  const version = ++sessionVersion;
  resetSession();
  loginButton.disabled = true;
  if (!user) {
    showView('login', false);
    loginStatus.textContent = '';
    loginButton.disabled = false;
    return;
  }
  loginStatus.textContent = 'Comprobando el acceso…';
  try {
    const role = await api.read(`settings/roles/${user.uid}`);
    if (version !== sessionVersion) return;
    if (role !== 'admin' && role !== 'reader') {
      // La cuenta puede ser válida en Authentication y carecer de acceso al regalo.
      await api.logout();
      if (version + 1 >= sessionVersion) loginStatus.textContent = 'Esta cuenta no tiene acceso al calendario.';
      return;
    }
    const [welcome, dates] = await Promise.all([api.read('welcome'), api.read('settings/days')]);
    if (version !== sessionVersion) return;
    if (!welcome?.title || !Array.isArray(welcome.paragraphs) || !days.every((day) => Number.isFinite(dates?.[day]))) {
      throw new Error('incomplete setup');
    }
    identity = { uid: user.uid, role };
    timing = dates;
    readDays = restoreRead(user.uid);
    try { readEvents = new Set(JSON.parse(localStorage.getItem(`love-advent:events:${user.uid}`) || '[]')); } catch { readEvents = new Set(); }
    loginForm.reset();
    attachWelcome(welcome);
    byId('logout').hidden = false;
    byId('editor-link').hidden = role !== 'admin';
    showView('welcome');
    subscriptions = [
      api.subscribe('.info/serverTimeOffset', (offset) => {
        if (version !== sessionVersion) return;
        clockOffset = Number(offset) || 0;
        if (connected) { refreshCalendar(); refreshEvents(); }
      }),
      api.subscribe('.info/connected', (online) => {
        if (version !== sessionVersion) return;
        connected = online === true;
        if (connected) { refreshCalendar(); refreshEvents(version); scheduleEventPoll(version); }
        else { clearTimeout(eventTimer); eventTimer = undefined; calendarStatus.textContent = 'Conectando para comprobar los sobres…'; }
      }),
    ];
    scheduleEventPoll();
  } catch {
    if (version !== sessionVersion) return;
    showView('login', false);
    loginStatus.textContent = 'No se pudo cargar el calendario. Comprueba la conexión e inténtalo de nuevo.';
    loginButton.disabled = false;
  }
}

for (const day of days) {
  const li = document.createElement('li');
  const button = document.createElement('button');
  const number = document.createElement('span');
  const seal = document.createElement('span');
  button.type = 'button';
  button.className = 'envelope';
  if (day === '24') button.classList.add('finale');
  number.className = 'number';
  number.textContent = day;
  number.setAttribute('aria-hidden', 'true');
  seal.className = 'seal';
  seal.setAttribute('aria-hidden', 'true');
  button.append(number, seal);
  button.addEventListener('click', () => openEnvelope(day, button));
  li.append(button);
  envelopes.append(li);
  buttons.set(day, button);
}

function renderCalendar() {
  const states = { locked: 'bloqueado', available: 'disponible', read: 'leído' };
  const seals = { locked: '·', available: '✦', read: '✓' };
  for (const [day, button] of buttons) {
    const state = !available.has(day) ? 'locked' : readDays.has(day) ? 'read' : 'available';
    button.disabled = state === 'locked';
    const status = pendingDays.has(day) ? 'bloqueado, pendiente de publicación' : states[state];
    button.setAttribute('aria-label', `${dayLabel(day)}, ${status}`);
    button.title = pendingDays.has(day) ? 'Pendiente de publicación' : '';
    if (button.dataset.state === state) continue;
    button.dataset.state = state;
    button.lastElementChild.textContent = seals[state];
  }
  byId('garden-progress').textContent = `${readDays.size} de 24 cartas abiertas`;
  for (const day of readDays) {
    if (garden.querySelector(`[data-day="${day}"]`)) continue;
    const index = Number(day) - 1;
    const flower = document.createElement('span');
    const blossom = document.createElement('span');
    flower.className = 'bloom';
    flower.dataset.day = day;
    blossom.className = index % 2 ? 'blossom sunflower' : 'blossom';
    flower.style.setProperty('--left', `${5 + index * 3.8}%`);
    flower.style.setProperty('--height', `${44 + (index * 17) % 46}px`);
    flower.style.setProperty('--bottom', `${10 + (index * 11) % 28}px`);
    flower.style.setProperty('--angle', `${(index * 13) % 31 - 15}deg`);
    flower.style.setProperty('--size', `${21 + (index * 11) % 13}px`);
    for (let i = 0; i < 10; i++) {
      const petal = document.createElement('i');
      petal.style.setProperty('--turn', `${i * 36}deg`);
      blossom.append(petal);
    }
    flower.append(blossom);
    garden.append(flower);
  }
}

async function refreshCalendar() {
  if (!identity || !connected) return;
  const refresh = ++refreshVersion;
  clearTimeout(timer);
  const estimatedTime = Date.now() + clockOffset;
  const currentDays = days.filter((day) => timing[day] <= estimatedTime);
  timer = setTimeout(refreshCalendar, nextRefresh(timing, estimatedTime));
  const results = await Promise.allSettled(currentDays.map((day) => api.read(`publications/${day}/revision`)));
  if (refresh !== refreshVersion || !identity || !connected) return;
  const newlyAvailable = [];
  let interrupted = false;
  for (const [index, response] of results.entries()) {
    const day = currentDays[index];
    if (response.status === 'fulfilled') {
      if (response.value) {
        if (!available.has(day)) newlyAvailable.push(day);
        available.add(day);
        pendingDays.delete(day);
      } else {
        available.delete(day);
        pendingDays.add(day);
      }
    } else if (String(response.reason?.code || response.reason?.message).toLowerCase().includes('permission')) {
      // La estimación puede preceder por poco al reloj de autorización de Firebase.
      if (Date.now() + clockOffset - timing[day] < 5_000) {
        clearTimeout(timer);
        timer = setTimeout(refreshCalendar, 500);
      }
    } else {
      interrupted = true;
    }
  }
  renderCalendar();
  calendarStatus.textContent = interrupted ? 'No se pudieron comprobar todos los sobres. Volveremos a intentarlo.' : '';
  if (activeView === 'calendar' && newlyAvailable.length) {
    byId('calendar-announcement').textContent = newlyAvailable.length === 1
      ? `El sobre del ${dayLabel(newlyAvailable[0])} está disponible.`
      : `${newlyAvailable.length} sobres disponibles.`;
  }
}

function scheduleEventPoll(version = sessionVersion) {
  clearTimeout(eventTimer);
  if (!identity || !connected || version !== sessionVersion) return;
  eventTimer = setTimeout(async () => {
    eventTimer = undefined;
    await refreshEvents(version);
    if (version === sessionVersion && identity && connected) scheduleEventPoll(version);
  }, 10_000);
}

async function refreshEvents(version = sessionVersion) {
  if (!identity || !connected || version !== sessionVersion || eventPollBusy) return;
  eventPollBusy = true;
  try {
    const index = await api.releasedEvents();
    if (version !== sessionVersion || !connected) return;
    const valid = Object.entries(index || {}).filter(([, entry]) => Number.isFinite(entry?.releaseAt) && typeof entry.revision === 'string');
    releasedEvents = Object.fromEntries(valid);
    renderEvents();
    if (!coverId && valid.length) {
      // Only the authorized event details can designate the permanent cover.
      const last = valid.sort((a, b) => b[1].releaseAt - a[1].releaseAt)[0];
      const details = await api.read(`eventPublications/${last[0]}/details`);
      if (version === sessionVersion && connected && details?.presentation === 'cover') {
        coverId = last[0];
        await openCover(coverId, details);
      }
    } else if (coverId && !coverDismissed && activeView !== 'event-cover') {
      await openCover(coverId);
    }
  } catch {
    // A denied or interrupted query cannot reveal a hidden event.
  } finally {
    if (version === sessionVersion) eventPollBusy = false;
  }
}

function renderEvents() {
  const box = byId('event-envelopes');
  box.replaceChildren();
  for (const [id, entry] of Object.entries(releasedEvents).sort((a, b) => a[1].releaseAt - b[1].releaseAt)) {
    if (id === coverId) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'event-envelope';
    button.dataset.eventId = id;
    button.textContent = readEvents.has(id) ? 'Volver a leer ✦' : 'Una carta para ti ✦';
    button.addEventListener('click', () => openEvent(id));
    box.append(button);
  }
  box.hidden = !box.childElementCount;
  renderCoverControl();
}

function renderCoverControl() {
  const button = byId('return-to-cover');
  if (button) button.hidden = !coverId || !coverDismissed;
}

async function openEvent(id) {
  if (!identity || !connected || !releasedEvents[id]) return;
  const version = sessionVersion;
  try {
    const envelope = [...byId('event-envelopes').querySelectorAll('button')].find((item) => item.dataset.eventId === id);
    if (envelope) {
      envelope.classList.add('is-opening');
      await new Promise((resolve) => setTimeout(resolve, motion.matches ? 0 : 520));
    }
    const details = await api.read(`eventPublications/${id}/details`);
    if (version !== sessionVersion || !connected || !releasedEvents[id] || !details) return;
    if (details.presentation === 'cover') {
      coverId = id;
      await openCover(id, details);
      return;
    }
    showLetter('Una carta para ti', details, (file) => api.read(`eventPublications/${id}/media/${file}`));
    readEvents.add(id);
    try { localStorage.setItem(`love-advent:events:${identity.uid}`, JSON.stringify([...readEvents])); } catch {}
    const countdown = byId('event-countdown');
    if (Number.isFinite(details.countdownTo)) {
      countdown.hidden = false;
      let advanced = false;
      const update = () => {
        const remaining = details.countdownTo - (Date.now() + clockOffset);
        countdown.textContent = remainingTime(details.countdownTo, Date.now() + clockOffset);
        if (remaining <= 0 && !advanced) { advanced = true; refreshEvents(); }
      };
      update();
      countdownTimer = setInterval(update, 1000);
    }
    letterDialog.classList.toggle('event-night-letter', details.presentation === 'night');
  } catch {
    // The server can revoke or defer access; keep the event hidden if it does.
    if (version === sessionVersion) { delete releasedEvents[id]; renderEvents(); }
  }
}

async function openCover(id, details) {
  if (!identity || !connected || !releasedEvents[id]) return;
  const version = sessionVersion;
  try {
    const content = details || await api.read(`eventPublications/${id}/details`);
    if (version !== sessionVersion || !connected || !content || content.presentation !== 'cover') return;
    clearLetter();
    coverPreview = false;
    coverId = id;
    coverDismissed = false;
    byId('event-cover-title').textContent = content.title || '';
    byId('event-cover-body').textContent = content.body || '';
    showView('event-cover');
    const update = () => { byId('relationship-time').textContent = elapsedRelationship(Date.now() + clockOffset, content.relationshipStart); };
    update();
    clearInterval(coverTimer);
    coverTimer = setInterval(update, 1000);
    renderEvents();
  } catch {
    // No authorized details means no transition.
  }
}

async function openEnvelope(day, button) {
  if (!identity || !available.has(day)) return;
  const session = sessionVersion;
  const request = ++letterVersion;
  button.classList.add('is-opening');
  button.setAttribute('aria-busy', 'true');
  const animation = new Promise((resolve) => setTimeout(resolve, motion.matches ? 0 : 360));
  try {
    const [letter] = await Promise.all([api.read(`publications/${day}/details`), animation]);
    if (request !== letterVersion || session !== sessionVersion || activeView !== 'calendar') return;
    if (!letter) throw new Error('missing letter');
    showLetter(day, letter, (id) => api.read(`publications/${day}/media/${id}`));
    readDays.add(day);
    try {
      localStorage.setItem(storageKey(identity.uid), JSON.stringify([...readDays]));
    } catch {
      // La lectura sigue visible durante esta sesión si el navegador restringe el almacenamiento.
    }
    renderCalendar();
  } catch {
    if (request === letterVersion && session === sessionVersion) {
      calendarStatus.textContent = 'No se pudo abrir la carta. Inténtalo otra vez.';
      refreshCalendar();
    }
  } finally {
    button.classList.remove('is-opening');
    button.removeAttribute('aria-busy');
  }
}

function showLetter(day, letter, loadMedia, preview = false) {
  clearLetter();
  if (preview && letter.presentation === 'cover') {
    coverPreview = true;
    byId('event-cover-title').textContent = letter.title || 'Vista previa';
    byId('event-cover-body').textContent = letter.body || '';
    showView('event-cover');
    return;
  }
  const version = letterVersion;
  const special = day === '24';
  letterDialog.classList.toggle('finale-letter', special);
  letterDialog.classList.toggle('event-night-letter', letter.presentation === 'night');
  letterDialog.classList.toggle('event-surprise-letter', !days.includes(day));
  letterDialog.querySelector('.letter-ornament').textContent = special ? '✦' : '✧';
  byId('letter-date').textContent = `${preview ? 'Vista previa · ' : ''}${days.includes(day) ? dayLabel(day) : day}`;
  byId('letter-title').textContent = letter.title || (special ? 'La sorpresa del día 24' : `Carta del día ${Number(day)}`);
  byId('letter-body').textContent = letter.body || '';
  const voucher = byId('letter-voucher');
  voucher.hidden = !letter.voucher;
  voucher.querySelector('p').textContent = letter.voucher || '';
  for (const [id, file] of Object.entries(letter.attachments || {})) {
    const li = document.createElement('li');
    const action = document.createElement('button');
    action.className = 'button secondary';
    action.type = 'button';
    action.textContent = `Abrir ${file.name}`;
    action.addEventListener('click', async () => {
      action.disabled = true;
      byId('letter-status').textContent = 'Cargando archivo…';
      try {
        const base64 = await loadMedia(id);
        if (version !== letterVersion) return;
        const blob = mediaBlob(base64, file.type, file.size);
        const url = URL.createObjectURL(blob);
        objectUrls.add(url);
        const kind = file.type.split('/')[0];
        const player = document.createElement(kind === 'image' ? 'img' : kind);
        if (kind === 'image') {
          player.alt = file.name;
        } else {
          player.controls = true;
          player.preload = 'metadata';
          player.setAttribute('playsinline', '');
          player.setAttribute('aria-label', file.name);
        }
        player.src = url;
        player.addEventListener('error', () => {
          if (version === letterVersion) byId('letter-status').textContent = 'Este navegador no pudo reproducir el archivo.';
        });
        action.replaceWith(player);
        byId('letter-status').textContent = '';
      } catch {
        if (version !== letterVersion) return;
        action.disabled = false;
        byId('letter-status').textContent = 'No se pudo abrir el archivo. Si la carta cambió, vuelve a abrir el sobre.';
      }
    });
    li.append(action);
    byId('letter-files').append(li);
  }
  letterDialog.showModal();
  const countdown = byId('event-countdown');
  if (Number.isFinite(letter.countdownTo)) {
    countdown.hidden = false;
    countdown.textContent = `Cuenta atrás · ${remainingTime(letter.countdownTo, Date.now() + clockOffset)}`;
  }
}

byId('close-letter').addEventListener('click', () => letterDialog.close());
letterDialog.addEventListener('close', () => {
  if (!letterDialog.open) clearLetter();
});
byId('back-to-calendar').addEventListener('click', () => {
  coverDismissed = Boolean(coverId);
  showView('calendar');
  renderCoverControl();
});
byId('return-to-cover').addEventListener('click', () => {
  if (!coverId) return;
  coverDismissed = false;
  openCover(coverId);
});
byId('open-gift').addEventListener('click', () => {
  coverDismissed = Boolean(coverId);
  showView('calendar');
  renderCoverControl();
});
byId('home').addEventListener('click', (event) => {
  event.preventDefault();
  if (identity && (activeView !== 'editor' || editor.canLeave())) showView('welcome');
});
byId('editor-link').addEventListener('click', () => {
  if (identity?.role !== 'admin') return;
  if (activeView === 'editor') {
    if (editor.canLeave()) showView('calendar');
  } else {
    showView('editor');
    editor.open();
    eventEditor.open();
  }
});
byId('logout').addEventListener('click', async () => {
  if (activeView === 'editor' && !editor.canLeave()) return;
  try {
    await api.logout();
  } catch {
    // Conserva la sesión si el navegador impide cerrarla y permite volver a intentarlo.
    byId('logout').focus();
  }
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { refreshCalendar(); refreshEvents(); }
});
window.addEventListener('focus', () => { refreshCalendar(); refreshEvents(); });
loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!api) return;
  const fields = new FormData(loginForm);
  const username = fields.get('username').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(username)) {
    loginStatus.textContent = 'Introduce tu nombre de usuario sin el dominio.';
    return;
  }
  loginButton.disabled = true;
  loginStatus.textContent = 'Iniciando sesión…';
  try {
    const result = await api.login(`${username}@loveadvent.example`, fields.get('password'));
    // Una credencial repetida puede devolver el mismo usuario sin emitir un nuevo evento.
    if (!identity && loginStatus.textContent === 'Iniciando sesión…') changeSession(result.user);
  } catch {
    loginStatus.textContent = 'No se pudo iniciar sesión. Revisa tus datos y la conexión.';
    loginButton.disabled = false;
  }
});

async function start() {
  if (!firebaseConfig) {
    loginStatus.textContent = 'El acceso privado todavía está pendiente de configuración.';
    return;
  }
  try {
    const [{ connect }, configuration] = await Promise.all([import('./backend.js'), import('./firebase-config.js')]);
    api = await connect(firebaseConfig, configuration.emulator);
    api.onSession(changeSession);
  } catch {
    loginStatus.textContent = 'No se pudo conectar con Firebase. Vuelve a cargar la página para intentarlo.';
  }
}

start();
