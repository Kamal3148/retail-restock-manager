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

export const repository = {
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
    const items = products.flatMap(product => {
      const raw = draft.quantities[product.id] ?? '0';
      const cartonQuantity = Number(raw);
      if (!/^\d*$/.test(raw) || !Number.isSafeInteger(cartonQuantity)) {
        throw new Error('Enter a valid whole-carton quantity for ' + product.name + '.');
      }
      if (!cartonQuantity) return [];
      return [{
        batchId: id,
        productId: product.id,
        productNameSnapshot: product.name,
        categorySnapshot: categories.find(category => category.id === product.categoryId).name,
        cartonQuantity,
        collectionStatus: 'pending',
        collectedAt: null,
      }];
    });
    if (!items.length) throw new Error('Enter a quantity for at least one product.');
    const totalCartons = items.reduce((sum, item) => sum + item.cartonQuantity, 0);
    if (!Number.isSafeInteger(totalCartons)) throw new Error('Enter a smaller carton total.');
    store('batches').add({
      id, employee, createdAt: new Date().toISOString(), completedAt: null,
      status: 'incomplete', totalProducts: items.length, totalCartons,
    });
    items.forEach(item => store('items').add(item));
    store('draft').put({ ...emptyDraft(), employee }, 'count');
    result(id);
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
          throw new Error('Record how many cartons you found for each product before completing the restock.');
        }
        store('batches').put({ ...batch, status: 'completed', completedAt: new Date().toISOString() });
      });
    });
  }),
};
