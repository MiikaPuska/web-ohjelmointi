'use strict';

const API = 'https://vectorsigma.org/briefer/api/v1';
const CUSTOMER = 10;

function apiUrl(path, params = {}) {
  const url = new URL(`${API}${path}`);
  url.searchParams.set('customer', CUSTOMER);
  url.searchParams.set('lang', 'fi');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url;
}

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) {
    const error = new Error(`HTTP ${res.status}`);
    error.status = res.status;
    error.retryAfter = Number(res.headers.get('Retry-After')) || 3;
    throw error;
  }
  return res.json();
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getWithRetry(url, onWait, tries = 3) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await getJSON(url);
    } catch (error) {
      if (error.status !== 429 || attempt === tries) throw error;
      onWait(error.retryAfter);
      await wait(error.retryAfter * 1000);
    }
  }
}

const capitalize = (text) => text.charAt(0).toLocaleUpperCase('fi') + text.slice(1);

function textOf(value) {
  if (typeof value === 'string' && value.trim() !== '') return value.trim();
  if (typeof value === 'number') return String(value);
  return null;
}

function errorMessage(error, what) {
  if (error.status === 429) {
    return `Palvelin on juuri nyt kiireinen, joten ${what} ei voitu ladata. Yritä hetken kuluttua uudelleen.`;
  }
  if (error.status >= 500) {
    return `Palvelimella on häiriö, joten ${what} ei voitu ladata. Yritä hetken kuluttua uudelleen.`;
  }
  return `${capitalize(what)} ei voitu ladata. Tarkista verkkoyhteytesi ja yritä uudelleen.`;
}

function initListing() {
  const list = document.querySelector('#book-list');
  if (!list) return;

  const template = document.querySelector('#book-template');
  const tools = document.querySelector('#tools');
  const searchForm = document.querySelector('#search-form');
  const searchInput = document.querySelector('#haku');
  const filters = document.querySelector('#filters');
  const sortToggle = document.querySelector('#sort-button');
  const sortMenu = document.querySelector('#sort-menu');
  const sortButtons = document.querySelectorAll('[data-sort]');
  const statusLine = document.querySelector('#status');
  const loadError = document.querySelector('#load-error');
  const loadErrorText = document.querySelector('#load-error-text');
  const retry = document.querySelector('#retry');
  const empty = document.querySelector('#empty');
  const loadMore = document.querySelector('#load-more');
  const moreWrap = loadMore.parentElement;

  const cards = [];
  const knownConditions = new Set(['kaikki']);
  let labels = {};

  const state = {
    query: '',
    condition: 'kaikki',
    sort: 'name',
    total: null,
    next: null,
    cursor: null,
    loading: false,
    failed: false,
    added: 0,
    run: 0,
  };

  const byName = (a, b) => a.dataset.title.localeCompare(b.dataset.title, 'fi');

  const conditionWord = (raw) => {
    const value = textOf(raw);
    if (value === null) return null;
    return textOf(labels[value]) ?? value;
  };

  function matches(card) {
    const query = state.query.trim().toLocaleLowerCase('fi');
    const text = `${card.dataset.title} ${card.dataset.author}`.toLocaleLowerCase('fi');
    const conditionOk = state.condition === 'kaikki' || card.dataset.condition === state.condition;
    return conditionOk && text.includes(query);
  }

  function makeCard(item) {
    const card = template.content.firstElementChild.cloneNode(true);
    const title = textOf(item.title ?? item.name) ?? 'Nimetön teos';
    const author = textOf(item.author);
    const condition = conditionWord(item.condition);
    const price = item.price == null || Number.isNaN(Number(item.price)) ? null : Number(item.price);

    card.dataset.title = title;
    card.dataset.author = author ?? '';
    card.dataset.condition = condition ? condition.toLocaleLowerCase('fi') : '';
    card.dataset.price = price ?? '';

    card.querySelector('.book-title').textContent = title;
    card.querySelector('.meta').textContent = [author, condition ? `Kunto: ${condition}` : 'Kunto ei tiedossa']
      .filter(Boolean)
      .join(' · ');
    card.querySelector('.price').textContent =
      price === null ? 'Kysy hinta myymälästä' : price.toLocaleString('fi-FI', { style: 'currency', currency: 'EUR' });

    const imageUrl = textOf(item.image);
    if (imageUrl) {
      const img = document.createElement('img');
      img.src = new URL(imageUrl, `${API}/`).href;
      img.alt = `Kansi: ${title}`;
      img.loading = 'lazy';
      img.addEventListener('error', () => img.remove());
      card.prepend(img);
    }
    return card;
  }

  function addFilter(condition) {
    if (!condition || knownConditions.has(condition)) return;
    knownConditions.add(condition);
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.filter = condition;
    button.setAttribute('aria-pressed', String(state.condition === condition));
    button.textContent = capitalize(condition);
    filters.append(button);
  }

  function update() {
    const order = state.sort === 'name' ? [...cards].sort(byName) : cards;
    let matched = 0;
    for (const card of order) {
      list.append(card);
      const isMatch = matches(card);
      card.hidden = !isMatch;
      if (isMatch) matched++;
    }

    const loaded = cards.length;
    const filtering = state.query.trim() !== '' || state.condition !== 'kaikki';
    empty.hidden = !(loaded > 0 && matched === 0);
    moreWrap.hidden = state.next === null || state.failed;
    if (state.loading || state.failed) return;

    let text;
    if (loaded === 0) text = 'Luettelo on tällä hetkellä tyhjä.';
    else if (!filtering) text = `${state.added > 0 ? `Lisättiin ${state.added} kirjaa. ` : ''}Näytetään ${loaded} / ${state.total ?? loaded} kirjaa`;
    else if (matched === 0) text = 'Ei hakutuloksia.';
    else text = `Hakuun sopii ${matched} ladatuista ${loaded} kirjasta.`;
    if (filtering && state.next !== null) text += ' Näytä lisää kirjoja hakeaksesi koko luettelosta.';
    statusLine.textContent = text;
  }

  async function loadLabels() {
    try {
      const customer = await getWithRetry(apiUrl('/customer'), () => {});
      const found = customer?.conditions;
      if (found && typeof found === 'object') labels = found;
    } catch {
      labels = {};
    }
    const keys = Object.keys(labels).sort((a, b) => Number(a) - Number(b));
    for (const key of keys) {
      const word = textOf(labels[key]);
      if (word) addFilter(word.toLocaleLowerCase('fi'));
    }
  }

  async function loadPage(cursor) {
    const run = state.run;
    state.loading = true;
    state.failed = false;
    state.cursor = cursor;
    loadError.hidden = true;
    list.setAttribute('aria-busy', 'true');
    statusLine.textContent = 'Ladataan kirjoja…';
    update();
    const params = {};
    if (cursor) params.cursor = cursor;
    if (state.sort === 'price-asc') params.sort = 'price';
    try {
      const page = await getWithRetry(apiUrl('/items', params), (seconds) => {
        if (run === state.run) statusLine.textContent = `Palvelin on kiireinen. Yritetään uudelleen ${seconds} s kuluttua…`;
      });
      if (run !== state.run) return;
      let added = 0;
      for (const item of Array.isArray(page.items) ? page.items : []) {
        const card = makeCard(item);
        cards.push(card);
        addFilter(card.dataset.condition);
        added++;
      }
      state.added = cursor ? added : 0;
      state.total = typeof page.total === 'number' ? page.total : null;
      state.next = page.next ?? null;
    } catch (error) {
      if (run !== state.run) return;
      state.failed = true;
      loadErrorText.textContent = errorMessage(error, 'kirjoja');
      loadError.hidden = false;
      statusLine.textContent = '';
    }
    state.loading = false;
    list.removeAttribute('aria-busy');
    update();
  }

  function restart() {
    state.run++;
    state.added = 0;
    for (const card of cards) card.remove();
    cards.length = 0;
    state.total = null;
    state.next = null;
    state.cursor = null;
    loadPage(null);
  }

  searchInput.addEventListener('input', () => {
    state.query = searchInput.value;
    state.added = 0;
    update();
  });

  searchForm.addEventListener('submit', (event) => {
    event.preventDefault();
  });

  filters.addEventListener('click', (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    state.condition = button.dataset.filter;
    state.added = 0;
    for (const other of filters.querySelectorAll('[data-filter]')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
    update();
  });

  for (const button of sortButtons) {
    button.addEventListener('click', () => {
      if (state.sort === button.dataset.sort) {
        sortMenu.hidePopover();
        return;
      }
      state.sort = button.dataset.sort;
      for (const other of sortButtons) {
        other.setAttribute('aria-pressed', String(other === button));
      }
      sortToggle.textContent = `Järjestys: ${button.textContent}`;
      sortMenu.hidePopover();
      restart();
    });
  }

  loadMore.addEventListener('click', async () => {
    if (state.loading) return;
    await loadPage(state.next);
    if (state.failed) retry.focus();
    else if (moreWrap.hidden) statusLine.focus();
  });

  retry.addEventListener('click', () => {
    if (!state.loading) loadPage(state.cursor);
  });

  document.querySelector('#list-fallback')?.remove();
  tools.hidden = false;
  statusLine.textContent = 'Ladataan kirjoja…';
  loadLabels().then(() => loadPage(null));
}

function renderCustomer(box, customer) {
  const nodes = [];

  const name = textOf(customer.company ?? customer.name);
  const addressLines = [textOf(customer.address), textOf(customer.town)].filter(Boolean);
  if (name || addressLines.length > 0) {
    const p = document.createElement('p');
    if (name) {
      const strong = document.createElement('strong');
      strong.textContent = name;
      p.append(strong);
    }
    for (const line of addressLines) {
      if (p.childNodes.length > 0) p.append(document.createElement('br'));
      p.append(line);
    }
    nodes.push(p);
  }

  const contact = customer.contact;
  const contactName = textOf(typeof contact === 'string' ? contact : contact?.name);
  const phone = textOf(customer.phone ?? contact?.phone);
  const email = textOf(customer.email ?? contact?.email);
  const contactLines = [
    contactName && `Yhteyshenkilö: ${contactName}`,
    phone && `Puhelin: ${phone}`,
    email && `Sähköposti: ${email}`,
  ].filter(Boolean);
  if (contactLines.length > 0) {
    const p = document.createElement('p');
    contactLines.forEach((line, index) => {
      if (index > 0) p.append(document.createElement('br'));
      p.append(line);
    });
    nodes.push(p);
  }

  const heading = document.createElement('h3');
  heading.textContent = 'Aukioloajat';
  nodes.push(heading);
  const hours = Array.isArray(customer.hours) ? customer.hours : [];
  if (hours.length === 0) {
    const p = document.createElement('p');
    p.textContent = 'Aukioloaikoja ei ole ilmoitettu.';
    nodes.push(p);
  } else {
    const ul = document.createElement('ul');
    for (const row of hours) {
      const li = document.createElement('li');
      if (typeof row === 'string') {
        li.textContent = row;
      } else {
        const days = textOf(row?.days);
        const open = textOf(row?.open);
        const close = textOf(row?.close);
        const time = open && close ? `${open}–${close}` : 'suljettu';
        li.textContent = days ? `${days}: ${time}` : time;
      }
      ul.append(li);
    }
    nodes.push(ul);
  }

  box.replaceChildren(...nodes);
}

async function initCustomer() {
  const box = document.querySelector('#customer-info');
  if (!box) return;

  box.setAttribute('aria-busy', 'true');
  box.textContent = 'Ladataan yhteystietoja…';
  try {
    const customer = await getWithRetry(apiUrl('/customer'), (seconds) => {
      box.textContent = `Palvelin on kiireinen. Yritetään uudelleen ${seconds} s kuluttua…`;
    });
    renderCustomer(box, customer);
  } catch (error) {
    const text = document.createElement('p');
    text.textContent = errorMessage(error, 'yhteystietoja');
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = 'Yritä uudelleen';
    button.addEventListener('click', initCustomer);
    box.replaceChildren(text, button);
  } finally {
    box.removeAttribute('aria-busy');
  }
}

function initContact() {
  const form = document.querySelector('#wish-form');
  if (!form) return;
  form.hidden = false;

  const STORAGE_KEY = 'vanha-sivu-toive';
  const fields = [...form.querySelectorAll('input, textarea')];
  const formStatus = document.querySelector('#form-status');

  const messages = {
    nimi: { valueMissing: 'Kirjoita nimesi.' },
    sahkoposti: {
      valueMissing: 'Kirjoita sähköpostiosoitteesi.',
      typeMismatch: 'Sähköpostiosoite ei näytä oikealta. Kokeile muotoa nimi@esimerkki.fi.',
    },
    kirja: { valueMissing: 'Kirjoita kirjan nimi tai kirjailija.' },
  };

  function showError(field) {
    const error = form.querySelector(`#${field.id}-error`);
    if (!error) return true;
    let problem = null;
    if (field.required && field.value.trim() === '') problem = 'valueMissing';
    else if (field.validity.typeMismatch) problem = 'typeMismatch';
    error.textContent = problem ? `Virhe: ${messages[field.id][problem]}` : '';
    error.hidden = !problem;
    field.setAttribute('aria-invalid', String(Boolean(problem)));
    return !problem;
  }

  function clearErrors() {
    for (const field of fields) {
      field.removeAttribute('aria-invalid');
      const error = form.querySelector(`#${field.id}-error`);
      if (error) error.hidden = true;
    }
  }

  function saveDraft() {
    const draft = Object.fromEntries(fields.map((field) => [field.name, field.value]));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    } catch {
    
    }
  }

  function loadDraft() {
    try {
      const draft = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
      for (const field of fields) field.value = draft[field.name] ?? '';
    } catch {
    
    }
  }

  form.addEventListener('input', (event) => {
    if (event.target.getAttribute('aria-invalid') === 'true') showError(event.target);
    saveDraft();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const invalid = fields.filter((field) => !showError(field));
    if (invalid.length > 0) {
      formStatus.textContent = `Lomakkeessa on ${invalid.length} korjattavaa kohtaa. Toivetta ei ole vielä lähetetty.`;
      invalid[0].focus();
      return;
    }
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
    }
    form.reset();
    clearErrors();
    formStatus.textContent = 'Kiitos, toiveesi on valmis! Etsimme kirjaa ja otamme yhteyttä.';
  });

  loadDraft();
}

const READ_KEY = 'vanha-sivu-luetut-uutiset';

function readIds() {
  try {
    const stored = JSON.parse(localStorage.getItem(READ_KEY) ?? '[]');
    return new Set(Array.isArray(stored) ? stored : []);
  } catch {
    return new Set();
  }
}

function saveReadIds(ids) {
  try {
    localStorage.setItem(READ_KEY, JSON.stringify([...ids]));
  } catch {
    return;
  }
}

function formatDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ''));
  if (!match) return null;
  return `${Number(match[3])}.${Number(match[2])}.${match[1]}`;
}

function makeNewsCard(item, read) {
  const id = String(item.id);
  const card = document.createElement('article');
  card.dataset.id = id;

  const date = formatDate(item.date);
  if (date) {
    const time = document.createElement('time');
    time.className = 'meta';
    time.dateTime = String(item.date);
    time.textContent = date;
    card.append(time);
  }

  const title = document.createElement('h3');
  title.textContent = String(item.title ?? '');
  const text = document.createElement('p');
  text.textContent = String(item.text ?? '');
  const button = document.createElement('button');
  button.type = 'button';

  function show(isRead) {
    if (isRead) card.dataset.read = 'true';
    else card.removeAttribute('data-read');
    button.textContent = isRead ? 'Luettu' : 'Merkitse luetuksi';
  }

  button.addEventListener('click', () => {
    read.add(id);
    saveReadIds(read);
    show(true);
  });

  show(read.has(id));
  card.append(title, text, button);
  return card;
}

async function initNews() {
  const box = document.querySelector('#news');
  const list = document.querySelector('#news-list');
  if (!box || !list) return;

  let items;
  try {
    const data = await getWithRetry(apiUrl('/news'), () => {});
    items = Array.isArray(data?.items) ? data.items.slice(0, 3) : [];
  } catch {
    return;
  }
  if (items.length === 0) return;

  const read = readIds();
  list.replaceChildren(...items.map((item) => makeNewsCard(item, read)));
  box.hidden = false;
}

initListing();
initCustomer();
initContact();
initNews();