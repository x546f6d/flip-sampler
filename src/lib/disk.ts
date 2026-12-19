// FLIP Sampler — project storage in the browser (IndexedDB). Light settings and heavy audio are
// stored as separate records so opening a page only reads the small part until audio is needed.

const DB = 'crate-sampler', VER = 2; // 2 added the crate (sample library)
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB, VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta');
        if (!d.objectStoreNames.contains('audio')) d.createObjectStore('audio');
        if (!d.objectStoreNames.contains('crate')) d.createObjectStore('crate'); // sample library: name, tag, length
        if (!d.objectStoreNames.contains('crateAudio')) d.createObjectStore('crateAudio'); // its audio, read only when used
      };
      r.onsuccess = () => {
        // a newer FLIP (after an update) needs to upgrade the database: let it, reopen on next use
        r.result.onversionchange = () => { r.result.close(); dbp = null; };
        r.result.onclose = () => { dbp = null; };
        res(r.result);
      };
      r.onerror = () => { dbp = null; rej(r.error); };
      r.onblocked = () => { dbp = null; rej(new Error('Storage blocked by another tab — reload open YouTube tabs.')); };
    });
  }
  return dbp;
}
const tx = async (stores, mode, fn) => {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(stores, mode);
    let out;
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Storage aborted (disk full?)'));
    out = fn(...stores.map((s) => t.objectStore(s)));
  });
};
const req = (r: IDBRequest): Promise<any> => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

async function save(key, meta, audio) {
  const stores = audio !== undefined ? ['meta', 'audio'] : ['meta'];
  await tx(stores, 'readwrite', (m, a) => {
    m.put(meta, key);
    if (audio !== undefined && a) a.put(audio, key);
  });
}
async function loadMeta(key) {
  const d = await db();
  return req(d.transaction('meta').objectStore('meta').get(key));
}
async function loadAudio(key) {
  const d = await db();
  return req(d.transaction('audio').objectStore('audio').get(key));
}
async function list() {
  const d = await db();
  const store = d.transaction('meta').objectStore('meta');
  const [keys, vals] = await Promise.all([req(store.getAllKeys()), req(store.getAll())]);
  return keys.map((k, i) => ({ key: k, name: vals[i].name, saved: vals[i].saved, bpm: vals[i].bpm }))
    .sort((a, b) => (b.saved || 0) - (a.saved || 0));
}
async function remove(key) {
  await tx(['meta', 'audio'], 'readwrite', (m, a) => { m.delete(key); a.delete(key); });
}
// ---- the crate: sounds kept across projects
export interface CrateItem { id: string; name: string; tag: string; dur: number; added: number }
async function crateAdd(item: CrateItem, audio: { sr: number; ch: Int16Array[] }) {
  await tx(['crate', 'crateAudio'], 'readwrite', (m, a) => { m.put(item, item.id); a.put(audio, item.id); });
}
async function crateList(): Promise<CrateItem[]> {
  const d = await db();
  const all: CrateItem[] = await req(d.transaction('crate').objectStore('crate').getAll());
  return all.sort((a, b) => b.added - a.added);
}
async function crateAudio(id: string): Promise<{ sr: number; ch: Int16Array[] } | undefined> {
  const d = await db();
  return req(d.transaction('crateAudio').objectStore('crateAudio').get(id));
}
async function crateUpdate(item: CrateItem) { await tx(['crate'], 'readwrite', (m) => { m.put(item, item.id); }); }
async function crateRemove(id: string) { await tx(['crate', 'crateAudio'], 'readwrite', (m, a) => { m.delete(id); a.delete(id); }); }

const CrateDisk = { save, loadMeta, loadAudio, list, remove, AUTOSAVE: '__autosave__', crateAdd, crateList, crateAudio, crateUpdate, crateRemove };
export default CrateDisk;
