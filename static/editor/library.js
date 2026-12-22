const DATABASE = "songestra-tabs";
const STORE = "files";
let connection;

function openDatabase(name, seed) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(name, 1);
    opening.onupgradeneeded = () => {
      if (!seed) {
        opening.transaction.abort();
        return;
      }
      const store = opening.result.createObjectStore(STORE, {
        keyPath: "name",
      });
      for (const row of seed) store.add(row);
    };
    opening.onerror = () => reject(opening.error);
    opening.onsuccess = () => resolve(opening.result);
  });
}

// Wait for commit, including the initial one-time import, before exposing rows.
function transact(db, mode, operation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = operation(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () =>
      reject(tx.error || Error("Library transaction cancelled"));
  });
}

async function initialRows() {
  if (!indexedDB.databases) return [];
  const databases = await indexedDB.databases();
  if (databases.some((d) => d.name === DATABASE)) return [];
  const previous = databases.filter(
    (d) => d.version === 1 && d.name?.endsWith("-tabs"),
  );
  if (previous.length !== 1) return [];
  const old = await openDatabase(previous[0].name);
  try {
    if (!old.objectStoreNames.contains(STORE)) return [];
    const rows = await transact(old, "readonly", (store) => store.getAll());
    if (!rows.every((row) => typeof row.name === "string" && row.data?.bytes))
      throw Error("Unsupported draft format. Previous data was preserved.");
    const prefix = old.name.slice(0, -"-tabs".length) + ":";
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const next = sourceKey(key.slice(prefix.length));
      if (localStorage.getItem(next) === null)
        localStorage.setItem(next, localStorage.getItem(key));
    }
    return rows;
  } finally {
    old.close();
  }
}

async function connect() {
  const db = await openDatabase(DATABASE, await initialRows());
  db.onversionchange = () => {
    db.close();
    connection = null;
  };
  return db;
}

async function useStore(mode, operation) {
  connection ??= connect().catch((e) => {
    connection = null;
    throw e;
  });
  return transact(await connection, mode, operation);
}
export const sourceKey = (id) => "songestra:source:" + id;
export const library = {
  put: (name, data) =>
    useStore("readwrite", (s) => s.put({ name, data, saved: Date.now() })),
  remove: (name) => useStore("readwrite", (s) => s.delete(name)),
  get: (name) => useStore("readonly", (s) => s.get(name)),
  list: async () =>
    (await useStore("readonly", (s) => s.getAll())).sort(
      (a, b) => b.saved - a.saved,
    ),
};
