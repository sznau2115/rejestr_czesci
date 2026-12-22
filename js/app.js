'use strict';
(() => {
/* ========== Baza danych ========== */
// Warstwa danych: IndexedDB (dane zostają w przeglądarce, także offline).
const DB_NAME = 'rejestr-czesci';
const STORE = 'parts';
let dbPromise;

function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = work(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

const getAll = () => run('readonly', (s) => s.getAll());
const get = (id) => run('readonly', (s) => s.get(id));
const put = (item) => run('readwrite', (s) => s.put(item));

// Scala dane z serwera: wygrywa nowsza wersja (updatedAt).
function merge(remote) {
  return run('readwrite', (store) => {
    for (const item of remote) {
      const req = store.get(item.id);
      req.onsuccess = () => {
        const local = req.result;
        if (!local || item.updatedAt >= local.updatedAt) store.put({ ...item, dirty: false });
      };
    }
  });
}

/* ========== Model ========== */
const CATEGORIES = {
  'Procesor': 'CPU',
  'Karta graficzna': 'GPU',
  'Pamięć RAM': 'RAM',
  'Płyta główna': 'MB',
  'Dysk': 'SSD',
  'Zasilacz': 'PSU',
  'Obudowa': 'CASE',
  'Chłodzenie': 'FAN',
  'Peryferia': 'USB',
  'Inne': 'ETC',
};

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
const oneOf = (v, list) => (list.includes(v) ? v : list[0]);

// Porządkuje dane z formularza i z importowanego pliku.
function clean(raw) {
  const qty = Math.floor(Number(raw.qty));
  const price = Number(raw.price);
  return {
    name: text(raw.name, 120),
    category: Object.hasOwn(CATEGORIES, raw.category) ? raw.category : 'Inne',
    maker: text(raw.maker, 80),
    serial: text(raw.serial, 80),
    qty: qty >= 1 ? qty : 1,
    price: price >= 0 ? price : 0,
    bought: date(raw.bought),
    warranty: date(raw.warranty),
    state: oneOf(raw.state, ['Nowa', 'Używana', 'Uszkodzona']),
    place: oneOf(raw.place, ['W magazynie', 'Zamontowana', 'W serwisie']),
    notes: text(raw.notes, 500),
  };
}

/* ========== Synchronizacja ========== */
// Synchronizacja z opcjonalnym serwerem (server.js).
// Na hostingu statycznym (np. GitHub Pages) aplikacja działa w trybie lokalnym.

const API = new URL('api/sync', document.baseURI);
let running = null;
let again = false;

async function once() {
  if (location.protocol === 'file:') return 'local';
  if (!navigator.onLine) return 'offline';
  try {
    const items = (await getAll()).map(({ dirty, ...item }) => item);
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
      signal: AbortSignal.timeout(10000),
    });
    if ([404, 405, 501].includes(res.status)) return 'local';
    if (!res.ok) return 'error';
    if (!res.headers.get('Content-Type')?.includes('application/json')) return 'local';
    const data = await res.json();
    await merge(data.items);
    return 'synced';
  } catch {
    return 'error';
  }
}

function sync() {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    let result;
    do {
      again = false;
      result = await once();
    } while (again);
    running = null;
    return result;
  })();
  return running;
}

/* ========== Interfejs ========== */
const $ = (id) => document.getElementById(id);
const newId = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const money = new Intl.NumberFormat('pl-PL', { style: 'currency', currency: 'PLN' });
const form = $('form');
const dialog = $('dialog');

let parts = [];
let editingId = null;
let syncState = 'local';

for (const name of Object.keys(CATEGORIES)) {
  form.category.add(new Option(name, name));
  $('filterCategory').add(new Option(name, name));
}

/* ---------- widok ---------- */

// Elementy budujemy przez textContent, więc dane użytkownika nie są traktowane jak HTML.
function el(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

const today = () => new Date().toLocaleDateString('sv-SE');
const plDate = (iso) => iso.split('-').reverse().join('.');

function daysLeft(iso) {
  return Math.round((Date.parse(iso) - Date.parse(today())) / 86400000);
}

function warrantyTag(part) {
  if (!part.warranty) return null;
  const days = daysLeft(part.warranty);
  if (days < 0) return el('span', 'tag bad', 'Po gwarancji');
  if (days <= 30) return el('span', 'tag bad', `Gwarancja kończy się ${plDate(part.warranty)}`);
  return el('span', 'tag', `Gwarancja do ${plDate(part.warranty)}`);
}

function row(part) {
  const li = el('li', 'part');
  li.dataset.id = part.id;

  const chip = el('div', 'chip', CATEGORIES[part.category] ?? 'ETC');
  chip.title = part.category;

  const info = el('div', 'info');
  info.append(el('h2', '', part.name));
  info.append(el('p', '', [part.category, part.maker].filter(Boolean).join(', ')));
  if (part.serial) info.append(el('p', '', `S/N: ${part.serial}`));
  if (part.notes) info.append(el('p', '', part.notes));
  const tags = el('div', 'tags');
  tags.append(el('span', part.state === 'Uszkodzona' ? 'tag bad' : 'tag', part.state));
  tags.append(el('span', 'tag', part.place));
  const w = warrantyTag(part);
  if (w) tags.append(w);
  if (part.dirty && syncState !== 'local') tags.append(el('span', 'tag pending', 'Czeka na synchronizację'));
  info.append(tags);

  const price = el('div', 'price', money.format(part.price * part.qty));
  price.append(el('small', '', `${part.qty} szt.`));

  const actions = el('div', 'actions');
  const edit = el('button', 'link', 'Edytuj');
  edit.type = 'button';
  edit.dataset.action = 'edit';
  const del = el('button', 'link del', 'Usuń');
  del.type = 'button';
  del.dataset.action = 'delete';
  actions.append(edit, del);

  li.append(chip, info, price, actions);
  return li;
}

const SORTERS = {
  new: (a, b) => b.updatedAt - a.updatedAt,
  name: (a, b) => a.name.localeCompare(b.name, 'pl'),
  value: (a, b) => b.price * b.qty - a.price * a.qty,
  warranty: (a, b) => (a.warranty || '9999').localeCompare(b.warranty || '9999'),
};

function render() {
  const q = $('search').value.trim().toLocaleLowerCase('pl');
  const category = $('filterCategory').value;
  const shown = parts
    .filter((p) => !category || p.category === category)
    .filter((p) => !q || [p.name, p.maker, p.serial, p.notes].join(' ').toLocaleLowerCase('pl').includes(q))
    .sort(SORTERS[$('sort').value]);

  $('list').replaceChildren(...shown.map(row));
  $('empty').hidden = shown.length > 0;
  $('emptyTitle').textContent = parts.length ? 'Nic nie pasuje' : 'Magazyn jest pusty';
  $('emptyText').textContent = parts.length
    ? 'Zmień szukaną frazę albo wybierz inną kategorię.'
    : 'Kliknij „Dodaj część”, aby zapisać pierwszy element. Działa też bez internetu.';

  const qty = parts.reduce((s, p) => s + p.qty, 0);
  const value = parts.reduce((s, p) => s + p.price * p.qty, 0);
  $('summary').textContent = `Sztuk: ${qty}, łączna wartość: ${money.format(value)}`;
  showStatus();
}

function showStatus() {
  const online = navigator.onLine;
  const waiting = parts.filter((p) => p.dirty).length;
  let message;
  if (!online) message = 'Tryb offline. Zmiany zapisują się na tym urządzeniu.';
  else if (syncState === 'synced') message = waiting ? `Online, do wysłania: ${waiting}` : 'Online, zsynchronizowano z serwerem';
  else if (syncState === 'error') message = 'Serwer nie odpowiada. Dane są zapisane na tym urządzeniu.';
  else message = 'Online, dane zapisane na tym urządzeniu';
  $('statusText').textContent = message;
  $('status').classList.toggle('offline', !online || syncState === 'error');
}

async function reload() {
  parts = (await getAll()).filter((p) => !p.deleted);
  render();
}

async function synchronise() {
  const result = await sync();
  // W trybie offline pamiętamy, czy serwer istnieje.
  if (result !== 'offline') syncState = result;
  localStorage.setItem('syncState', syncState);
  await reload();
}

async function save(item) {
  await put({ ...item, updatedAt: Date.now(), dirty: true });
  await reload();
  synchronise();
}

/* ---------- komunikaty ---------- */

let toastTimer;
function toast(message, label, action, duration = 6000) {
  clearTimeout(toastTimer);
  $('toastText').textContent = message;
  const btn = $('toastAction');
  btn.hidden = !label;
  btn.textContent = label ?? '';
  btn.onclick = () => {
    $('toast').hidden = true;
    action?.();
  };
  $('toast').hidden = false;
  if (duration) toastTimer = setTimeout(() => ($('toast').hidden = true), duration);
}

/* ---------- formularz i lista ---------- */

function openForm(part) {
  form.reset();
  editingId = part?.id ?? null;
  $('dialogTitle').textContent = part ? 'Edycja części' : 'Nowa część';
  if (part) {
    for (const [key, value] of Object.entries(clean(part))) form.elements[key].value = value;
  }
  dialog.showModal();
}

$('addBtn').addEventListener('click', () => openForm());
$('cancelBtn').addEventListener('click', () => dialog.close());

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = clean(Object.fromEntries(new FormData(form)));
  if (!data.name) {
    form.elements.name.value = '';
    form.reportValidity();
    return;
  }
  try {
    await save({ ...data, id: editingId ?? newId(), deleted: false });
    dialog.close();
    toast('Zapisano część');
  } catch (error) {
    console.error(error);
    toast('Nie udało się zapisać. Sprawdź wolne miejsce na urządzeniu.');
  }
});

$('list').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const part = await get(button.closest('.part').dataset.id);
  if (button.dataset.action === 'edit') return openForm(part);
  // Usunięcie to tylko znacznik, dzięki temu synchronizuje się z serwerem.
  await save({ ...part, deleted: true });
  toast(`Usunięto: ${part.name}`, 'Cofnij', () => save({ ...part, deleted: false }));
});

for (const id of ['search', 'filterCategory', 'sort']) $(id).addEventListener('input', render);

/* ---------- eksport i import ---------- */

function download(name, content, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

$('exportJson').addEventListener('click', () => {
  const data = parts.map(({ dirty, deleted, ...p }) => p);
  download(`czesci-${today()}.json`, JSON.stringify(data, null, 2), 'application/json');
});

$('exportCsv').addEventListener('click', () => {
  const columns = {
    name: 'Nazwa', category: 'Kategoria', maker: 'Producent', serial: 'Numer seryjny', qty: 'Ilość',
    price: 'Cena', bought: 'Data zakupu', warranty: 'Gwarancja do', state: 'Stan', place: 'Gdzie', notes: 'Uwagi',
  };
  const cell = (value) => {
    let s = typeof value === 'number' ? String(value).replace('.', ',') : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // ochrona przed formułami w Excelu
    return `"${s.replaceAll('"', '""')}"`;
  };
  const lines = [Object.values(columns), ...parts.map((p) => Object.keys(columns).map((k) => p[k]))];
  download(`czesci-${today()}.csv`, '\ufeff' + lines.map((l) => l.map(cell).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
});

$('importBtn').addEventListener('click', () => $('importFile').click());
$('importFile').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const valid = data.filter((raw) => raw && clean(raw).name);
    for (const raw of valid) {
      const id = typeof raw.id === 'string' && raw.id ? raw.id : newId();
      await put({ ...clean(raw), id, deleted: false, dirty: true, updatedAt: Date.now() });
    }
    await reload();
    synchronise();
    toast(`Wczytano pozycji: ${valid.length}`);
  } catch {
    toast('To nie jest kopia z tej aplikacji. Wybierz plik JSON.');
  }
});

/* ---------- sieć ---------- */

addEventListener('online', synchronise);
addEventListener('offline', showStatus);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') synchronise();
});

/* ---------- PWA ---------- */

let installPrompt;
addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event;
  $('installBtn').hidden = false;
});
$('installBtn').addEventListener('click', async () => {
  $('installBtn').hidden = true;
  await installPrompt?.prompt();
  installPrompt = null;
});
addEventListener('appinstalled', () => ($('installBtn').hidden = true));

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let updating = false;
  navigator.serviceWorker.register('./sw.js').then((registration) => {
    const offer = (worker) =>
      toast('Jest nowa wersja aplikacji', 'Odśwież', () => {
        updating = true;
        worker.postMessage('SKIP_WAITING');
      }, 0);
    if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
      });
    });
  }).catch((error) => console.error('Service Worker:', error));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating) location.reload();
  });
}

// Prosimy przeglądarkę, by nie usuwała danych przy braku miejsca.
navigator.storage?.persist?.();

syncState = localStorage.getItem('syncState') ?? 'local';
reload().then(synchronise).catch((error) => {
  console.error(error);
  $('statusText').textContent = 'Przeglądarka blokuje zapis danych. Wyłącz tryb prywatny i odśwież.';
});
})();
