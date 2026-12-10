import { categories, products } from './catalog.js';
import { collectedQuantity, repository } from './data.js';

const main = document.querySelector('#main');
const nav = document.querySelector('#nav');
const feedback = document.querySelector('#feedback');
const dialog = document.querySelector('#confirmation');
const quantityDialog = document.querySelector('#collection-quantity');
const quantityInput = quantityDialog.querySelector('input');
const quantitySummary = quantityDialog.querySelector('output');
let quantityTarget;
const dateFormat = new Intl.DateTimeFormat('en-CA', { dateStyle: 'medium', timeStyle: 'short' });
const formatDate = value => dateFormat.format(new Date(value));
const escape = value => String(value).replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const icons = {
  count: '<path d="M4 7h16v13H4zM8 7V4h8v3m-8 5h8m-8 4h5"/>',
  picking: '<path d="M9 4h6l1 2h3v15H5V6h3zm-1 9 2 2 5-5"/>',
  history: '<path d="M4 11a8 8 0 1 1 1 6M4 5v6h6m2-4v5l3 2"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
const heading = (section, title, description) => `<div class="heading"><div class="eyebrow">${section}</div><h1>${title}</h1><p>${description}</p></div>`;
const searchBox = (value, label) => `<label class="search">${icon('search')}<input id="search" type="search" aria-label="${label}" placeholder="${label}" value="${escape(value)}"></label>`;
const empty = (title, description, action = '') => `<div class="empty"><h2>${title}</h2><p>${description}</p>${action}</div>`;
const status = (label, success = false) => `<span class="badge ${success ? 'success' : ''}">${success ? icon('check') : ''}${label}</span>`;
const itemStates = { pending: 'Pending', collected: 'Collected', partial: 'Partial', unavailable: 'Unavailable' };

let draft;
let batch;
let batches = [];
let page = 'count';
let query = '';
let filter = 'all';
let view = '';
let revision = 0;
let busy = false;
let timer;

function notify(message, undo) {
  clearTimeout(timer);
  feedback.replaceChildren(document.createTextNode(message));
  if (undo) {
    const button = document.createElement('button');
    button.textContent = 'Undo';
    button.addEventListener('click', undo);
    feedback.append(button);
  }
  feedback.classList.add('visible');
  timer = setTimeout(() => feedback.classList.remove('visible'), 4500);
}

function showError(error) {
  notify(error.message || 'The change could not be saved. Try again.');
}

function saveDraft() {
  return repository.saveDraft(draft).catch(showError);
}

function renderNavigation() {
  nav.innerHTML = ['count', 'picking', 'history'].map(section =>
    `<a href="#${section}" ${page === section ? 'aria-current="page"' : ''}>${icon(section)}${section[0].toUpperCase() + section.slice(1)}</a>`).join('');
}

function countRows() {
  const term = query.trim().toLowerCase();
  return categories.map(category => {
    const rows = products.filter(product => product.categoryId === category.id && product.name.toLowerCase().includes(term));
    if (!rows.length) return '';
    return `<section class="group"><h2>${escape(category.name)} <span>${rows.length}</span></h2>${rows.map(product =>
      `<div class="product"><label for="qty-${product.id}">${escape(product.name)}</label><div class="stepper">
        <button type="button" data-step="-1" data-product="${product.id}" aria-label="Decrease cartons for ${escape(product.name)}">−</button>
        <input id="qty-${product.id}" data-quantity="${product.id}" inputmode="numeric" pattern="[0-9]*" value="${escape(draft.quantities[product.id] ?? '0')}">
        <button type="button" data-step="1" data-product="${product.id}" aria-label="Increase cartons for ${escape(product.name)}">+</button>
      </div></div>`).join('')}</section>`;
  }).join('') || empty('No matching products', 'Try a different product name.');
}

function draftTotals() {
  const quantities = Object.values(draft.quantities).map(Number);
  const cartons = quantities.reduce((sum, quantity) => sum + quantity, 0);
  return { selected: quantities.filter(quantity => quantity > 0).length, cartons };
}

function updateDraftSummary() {
  const { selected, cartons } = draftTotals();
  document.querySelector('#draft-total').textContent = `${selected} products · ${cartons} cartons`;
  document.querySelector('#generate').disabled = busy || !selected || !draft.employee.trim();
}

function renderCount() {
  main.innerHTML = heading('Restock operations', 'Count cartons', 'Enter the cartons needed for each product to start a picking list.') +
    `<div class="layout"><div><div class="toolbar">${searchBox(query, 'Search products')}</div><div id="rows">${countRows()}</div></div>
    <aside class="action-panel"><label for="employee">Employee name</label><input id="employee" autocomplete="name" maxlength="100" placeholder="Enter your name" value="${escape(draft.employee)}">
    <div class="action-bar"><strong id="draft-total"></strong><button id="generate" class="primary" data-action="generate">Generate Restock List</button></div></aside></div>`;
  updateDraftSummary();
}

function batchCard(record, section) {
  return `<a class="batch-card" href="#${section}/${record.id}"><div><strong>Batch ${record.id.slice(0, 8).toUpperCase()}</strong>
    <p>${escape(record.employee)} · ${formatDate(record.createdAt)}</p><p>${record.totalProducts} products · ${record.totalCartons} cartons</p></div>
    ${status(record.status === 'completed' ? 'Completed' : 'In progress', record.status === 'completed')}</a>`;
}

function renderList() {
  const history = page === 'history';
  const records = batches.filter(record => record.status === (history ? 'completed' : 'incomplete'))
    .sort((a, b) => (history ? b.completedAt.localeCompare(a.completedAt) : b.createdAt.localeCompare(a.createdAt)));
  main.innerHTML = heading('Restock operations', history ? 'Restock history' : 'Picking', history ? 'Review completed restock batches.' : 'Resume an open batch and track the cartons you collect.') +
    (records.map(record => batchCard(record, page)).join('') ||
      empty(history ? 'No completed batches' : 'No open batches',
        history ? 'Completed restocks will appear here.' : 'Enter carton quantities to generate a picking list.',
        history ? '' : '<a class="button primary" href="#count">Go to Count</a>'));
}

function itemActions(item) {
  if (batch.status === 'completed') return '';
  const button = (label, next, style = '') => `<button class="${style}" data-action="item-status" data-next="${next}"
    data-product="${escape(item.productId)}" aria-label="${label}: ${escape(item.productNameSnapshot)}">${label}</button>`;
  const actions = {
    pending: () => button('Mark as Collected', 'collected', 'primary') +
      button('Mark Unavailable', 'unavailable', 'shortage-action'),
    collected: () => button('Undo Collection', 'pending', 'undo'),
    partial: () => button('Undo Collection', 'pending', 'undo'),
    unavailable: () => button('Undo Unavailable', 'pending', 'undo'),
  };
  return `<div class="picking-actions">${actions[item.collectionStatus]()}</div>`;
}

function pickingRows() {
  const term = query.trim().toLowerCase();
  const groups = new Map();
  for (const item of batch.items) {
    const items = groups.get(item.categorySnapshot) || [];
    items.push(item);
    groups.set(item.categorySnapshot, items);
  }
  const ordered = [...groups].sort(([a], [b]) => a.localeCompare(b));
  return ordered.map(([category, items]) => {
    const visible = items.filter(item => (filter === 'all' || item.collectionStatus === filter) &&
      item.productNameSnapshot.toLowerCase().includes(term));
    if (!visible.length) return '';
    return `<section class="group"><h2>${escape(category)} <span>${visible.length}</span></h2>${visible.map(item => {
      const state = item.collectionStatus;
      const cartons = collectedQuantity(item);
      return `<article class="product picking-row ${state}"><div class="picking-item"><strong>${escape(item.productNameSnapshot)}</strong>
      <p>${item.cartonQuantity} ${item.cartonQuantity === 1 ? 'carton' : 'cartons'} requested</p>
      ${state === 'partial' ? `<p>${cartons} collected · ${item.cartonQuantity - cartons} unavailable</p>` : ''}
      ${status(itemStates[state], state === 'collected')}</div>${itemActions(item)}</article>`;
    }).join('')}</section>`;
  }).join('') || empty('No matching products', 'Change the filter or search to see more products.');
}

function renderBatch() {
  const completed = batch.status === 'completed';
  const collected = batch.items.reduce((total, item) => total + collectedQuantity(item), 0);
  const pending = batch.items.reduce((total, item) => total + (item.collectionStatus === 'pending' ? item.cartonQuantity : 0), 0);
  const checked = batch.totalCartons - pending;
  const shortage = checked - collected;
  main.innerHTML = heading('Batch ' + batch.id.slice(0, 8).toUpperCase(), completed ? 'Restock completed' : 'Picking list',
    `${escape(batch.employee)} · ${formatDate(batch.createdAt)}`) +
    `<div class="layout"><aside class="action-panel progress-card">
      <h2>Carton progress</h2><div class="metrics"><div><strong>${pending}</strong>Pending</div><div><strong>${collected}</strong>Collected</div><div><strong>${shortage}</strong>Unavailable</div></div>
      <progress value="${checked}" max="${batch.totalCartons}" aria-label="Cartons accounted for"></progress>
      <p>${collected} of ${batch.totalCartons} cartons collected</p>
      ${completed ? `<p>${status('Completed', true)} ${formatDate(batch.completedAt)}</p><a href="#history">View Restock History</a>` :
        `<div class="action-bar"><p>${pending ? 'Record how many cartons you found for each product.' : 'All cartons accounted for.'}</p><button class="primary" data-action="complete" ${pending ? 'disabled' : ''}>Complete Restock</button></div>`}
      </aside><div class="worklist"><div class="toolbar">${searchBox(query, 'Search products')}
      <div class="filters" role="group" aria-label="Collection status">${['all', ...Object.keys(itemStates)].map(value =>
        `<button data-filter="${value}" aria-pressed="${filter === value}">${value[0].toUpperCase() + value.slice(1)}</button>`).join('')}</div></div>
      <div id="rows">${pickingRows()}</div></div></div>`;
}

async function route() {
  const current = ++revision;
  const [section, id] = location.hash.slice(1).split('/');
  page = ['count', 'picking', 'history'].includes(section) ? section : 'count';
  view = id || '';
  query = '';
  filter = 'all';
  renderNavigation();
  main.setAttribute('aria-busy', 'true');
  try {
    if (page === 'count') {
      const saved = await repository.loadDraft();
      if (current !== revision) return;
      draft = saved;
      renderCount();
    } else if (id) {
      const saved = await repository.get(id);
      if (current !== revision) return;
      batch = saved;
      if (batch) renderBatch();
      else main.innerHTML = empty('Batch unavailable', 'This batch could not be found on this device.', '<a href="#picking">View open batches</a>');
    } else {
      const saved = await repository.list();
      if (current !== revision) return;
      batches = saved;
      renderList();
    }
    window.scrollTo(0, 0);
  } catch (error) {
    if (current === revision) main.innerHTML = empty('Storage unavailable', escape(error.message), '<button data-action="retry">Try again</button>');
  } finally {
    if (current === revision) main.removeAttribute('aria-busy');
  }
}

async function recordCollection(id, productId, cartons) {
  if (busy) return;
  busy = true;
  try {
    await repository.recordCollection(id, productId, cartons);
    const saved = await repository.get(id);
    if (view === id && saved) {
      batch = saved;
      renderBatch();
      main.querySelector(`[data-product="${productId}"]`)?.focus({ preventScroll: true });
    }
    const message = cartons === null ? 'Product returned to Pending.' :
      cartons === 0 ? 'Product marked unavailable.' : `${cartons} ${cartons === 1 ? 'carton' : 'cartons'} collected.`;
    notify(message, cartons === null ? undefined : () => recordCollection(id, productId, null));
  } catch (error) { showError(error); }
  finally { busy = false; }
}

main.addEventListener('input', event => {
  if (main.hasAttribute('aria-busy')) return;
  const input = event.target;
  if (input.id === 'search') {
    query = input.value;
    document.querySelector('#rows').innerHTML = page === 'count' ? countRows() : pickingRows();
  } else if (input.id === 'employee' || input.dataset.quantity) {
    if (busy) return;
    if (input.id === 'employee') draft.employee = input.value;
    else {
      if (!/^\d*$/.test(input.value) || !Number.isSafeInteger(Number(input.value))) {
        input.value = draft.quantities[input.dataset.quantity] ?? '0';
        notify('Enter a whole number of cartons.');
        return;
      }
      draft.quantities[input.dataset.quantity] = input.value;
    }
    updateDraftSummary();
    void saveDraft();
  }
});

main.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button || busy || main.hasAttribute('aria-busy')) return;
  const { action, product, step } = button.dataset;
  if (button.dataset.filter) {
    filter = button.dataset.filter;
    main.querySelectorAll('[data-filter]').forEach(option =>
      option.setAttribute('aria-pressed', String(option === button)));
    document.querySelector('#rows').innerHTML = pickingRows();
  } else if (step) {
    const quantity = Math.max(0, Number(draft.quantities[product] || 0) + Number(step));
    if (!Number.isSafeInteger(quantity)) return;
    draft.quantities[product] = String(quantity);
    document.getElementById('qty-' + product).value = quantity;
    updateDraftSummary();
    void saveDraft();
  } else if (action === 'generate') {
    busy = true;
    const origin = revision;
    const inputs = [...main.querySelectorAll('input')];
    inputs.forEach(input => { input.readOnly = true; });
    updateDraftSummary();
    try {
      const id = await repository.generate(draft);
      if (origin === revision) location.hash = 'picking/' + id;
      notify('Picking list saved.');
    } catch (error) { showError(error); }
    finally {
      busy = false;
      inputs.forEach(input => { input.readOnly = false; });
      if (page === 'count' && document.querySelector('#generate')) updateDraftSummary();
    }
  } else if (action === 'item-status') {
    const item = batch.items.find(entry => entry.productId === product);
    const next = button.dataset.next;
    if (next === 'collected' && item.cartonQuantity > 1) {
      quantityTarget = { id: batch.id, item };
      quantityDialog.querySelector('#quantity-product').textContent = item.productNameSnapshot;
      quantityInput.max = item.cartonQuantity;
      quantityInput.value = '';
      quantitySummary.textContent = `${item.cartonQuantity} cartons requested.`;
      quantityDialog.returnValue = 'cancel';
      quantityDialog.showModal();
    } else {
      await recordCollection(batch.id, product, { collected: item.cartonQuantity, unavailable: 0, pending: null }[next]);
    }
  } else if (action === 'complete') {
    dialog.dataset.batch = batch.id;
    dialog.returnValue = 'cancel';
    dialog.showModal();
  } else if (action === 'retry') {
    await route();
  }
});

quantityInput.addEventListener('input', () => {
  const requested = quantityTarget.item.cartonQuantity;
  const remaining = requested - quantityInput.valueAsNumber;
  quantitySummary.textContent = quantityInput.validity.valid
    ? `${remaining} of ${requested} cartons will be recorded as unavailable.`
    : `Enter a whole number from 1 to ${requested}.`;
});

quantityDialog.addEventListener('close', () => {
  const { id, item } = quantityTarget;
  if (quantityDialog.returnValue === 'save' && quantityInput.validity.valid && view === id) {
    void recordCollection(id, item.productId, quantityInput.valueAsNumber);
  }
});

dialog.addEventListener('close', async () => {
  if (dialog.returnValue !== 'complete' || busy) return;
  busy = true;
  const id = dialog.dataset.batch;
  try {
    await repository.complete(id);
    if (view === id) location.hash = 'history/' + id;
    notify('Restock completed and saved to History.');
  } catch (error) { showError(error); }
  finally { busy = false; }
});

window.addEventListener('hashchange', route);
void route();
