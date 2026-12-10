import { categories, products } from "./catalog.js";
const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('restock-manager', 1);
  request.onupgradeneeded = () => {
    const db = request.result;
    db.createObjectStore('draft');
    db.createObjectStore('batches', { keyPath: 'id' });
    db.createObjectStore('items', { keyPath: ['batchId', 'productId'] })
      .createIndex('byBatch', 'batchId');
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

async function transaction(names, mode, work) {
  const db = await database;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, mode);
    let result;
    let error;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(error || tx.error || new Error('Storage transaction interrupted.'));
    const read = (request, callback) => {
      request.onsuccess = () => perform(() => callback(request.result));
    };
    function perform(callback) {
      try { callback(); } catch (cause) {
        error = cause;
        tx.abort();
      }
    }
    perform(() => work(name => tx.objectStore(name), read, value => { result = value; }));
  });
}

export const emptyDraft = () => ({ employee: '', quantities: Object.fromEntries(products.map(p => [p.id, '0'])) });

export const collectedQuantity = item => item.collectedCartons ??
  (item.collectionStatus === 'collected' ? item.cartonQuantity : 0);

const initialCatalog = products.map(product => ({
  id: product.id, name: product.name, unit: 'carton',
  category: categories.find(category => category.id === product.categoryId).name,
}));
const clean = value => value.normalize('NFKC').trim().replace(/\s+/g, ' ');
const nameKey = value => clean(value).toLowerCase();

export const repository = {
  loadCatalog: () => transaction(['draft'], 'readonly', (store, read, result) =>
    read(store('draft').get('catalog'), value => result(value ?? initialCatalog))),
  changeProduct: (id, product) => transaction(['draft'], 'readwrite', (store, read) => {
    const bucket = store('draft');
    read(bucket.get('catalog'), saved => {
      const catalog = saved ?? initialCatalog;
      const existing = id && catalog.find(entry => entry.id === id);
      if (id && !existing) throw new Error('That product was already removed.');
      let next = catalog.filter(entry => entry.id !== id);
      if (product) {
        const name = clean(product.name);
        const category = clean(product.category);
        if (!name || !category || name.length > 100 || category.length > 60 ||
            !['carton', 'unit'].includes(product.unit)) throw new Error('Enter a valid product name, category, and unit.');
        if (next.some(entry => nameKey(entry.name) === nameKey(name))) throw new Error('A product with that name already exists.');
        const entry = { id: id || crypto.randomUUID(), name, category, unit: product.unit };
        next = existing ? catalog.map(current => current.id === id ? entry : current) : [...catalog, entry];
      }
      bucket.put(next, 'catalog');
      if (existing && (!product || existing.unit !== product.unit)) {
        read(bucket.get('count'), draft => {
          if (!draft) return;
          delete draft.quantities[id];
          bucket.put(draft, 'count');
        });
      }
    });
  }),
  loadDraft: () => transaction(['draft'], 'readonly', (store, read, result) =>
    read(store('draft').get('count'), value => result(value || emptyDraft()))),
  saveDraft: draft => transaction(['draft'], 'readwrite', store => store('draft').put(draft, 'count')),
  list: () => transaction(['batches'], 'readonly', (store, read, result) =>
    read(store('batches').getAll(), result)),
  get: id => transaction(['batches', 'items'], 'readonly', (store, read, result) => {
    read(store('batches').get(id), batch => {
      if (batch) read(store('items').index('byBatch').getAll(id), items => result({ ...batch, items }));
    });
  }),
  generate: draft => transaction(['draft', 'batches', 'items'], 'readwrite', (store, read, result) => {
    const employee = draft.employee.trim();
    if (!employee) throw new Error('Enter an employee name.');
    const id = crypto.randomUUID();
    read(store('draft').get('catalog'), saved => {
      const items = (saved ?? initialCatalog).flatMap(product => {
        const raw = draft.quantities[product.id] ?? '0';
        const cartonQuantity = Number(raw);
        if (!/^\d*$/.test(raw) || !Number.isSafeInteger(cartonQuantity)) {
          throw new Error('Enter a valid whole number for ' + product.name + '.');
        }
        if (!cartonQuantity) return [];
        return [{
          batchId: id,
          productId: product.id,
          productNameSnapshot: product.name,
          categorySnapshot: product.category,
          unit: product.unit,
          cartonQuantity,
          collectionStatus: 'pending',
          collectedAt: null,
        }];
      });
      if (!items.length) throw new Error('Enter a quantity for at least one product.');
      const totalCartons = items.reduce((sum, item) => sum + item.cartonQuantity, 0);
      if (!Number.isSafeInteger(totalCartons)) throw new Error('Enter a smaller restock total.');
      const totalUnits = items.reduce((sum, item) => sum + (item.unit === 'unit' ? item.cartonQuantity : 0), 0);
      store('batches').add({
        id, employee, createdAt: new Date().toISOString(), completedAt: null,
        status: 'incomplete', totalProducts: items.length, totalCartons: totalCartons - totalUnits, totalUnits,
      });
      items.forEach(item => store('items').add(item));
      store('draft').put({ ...emptyDraft(), employee }, 'count');
      result(id);
    });
  }),
  recordCollection: (id, productId, cartons) => transaction(['batches', 'items'], 'readwrite', (store, read) => {
    read(store('batches').get(id), batch => {
      if (batch?.status !== 'incomplete') throw new Error('This batch is no longer open.');
      read(store('items').get([id, productId]), item => {
        if (!item) throw new Error('This product is missing from the batch.');
        if (cartons !== null && (!Number.isSafeInteger(cartons) || cartons < 0 || cartons > item.cartonQuantity)) {
          throw new Error('Enter a whole number up to the requested quantity.');
        }
        let collectionStatus = 'pending';
        if (cartons === 0) collectionStatus = 'unavailable';
        else if (cartons === item.cartonQuantity) collectionStatus = 'collected';
        else if (cartons !== null) collectionStatus = 'partial';
        store('items').put({
          ...item,
          collectionStatus,
          collectedCartons: cartons,
          collectedAt: cartons > 0 ? new Date().toISOString() : null,
        });
      });
    });
  }),
  complete: id => transaction(['batches', 'items'], 'readwrite', (store, read) => {
    read(store('batches').get(id), batch => {
      if (batch?.status !== 'incomplete') throw new Error('This batch is no longer open.');
      read(store('items').index('byBatch').getAll(id), items => {
        if (!items.length || items.some(item => item.collectionStatus === 'pending')) {
          throw new Error('Record how many you found for each product before completing the restock.');
        }
        store('batches').put({ ...batch, status: 'completed', completedAt: new Date().toISOString() });
      });
    });
  }),
};
