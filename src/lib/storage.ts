import { ExportSettings, Hull3DSettings, WarpSettings } from './types';

export interface PersistedWorkspace {
  netRaw?: string;
  netFileName?: string;
  artRaw?: string;
  artFileName?: string;
  warpSettings?: Partial<WarpSettings>;
  hull3D?: Partial<Hull3DSettings>;
  exportSettings?: Partial<ExportSettings>;
  layout?: 'both' | '2d' | '3d';
  updatedAt?: number;
}

const DB_NAME = 'ew-waka-net-molder';
const DB_VERSION = 1;
const STORE_NAME = 'workspace';
const KEY = 'last-session';
const SETTINGS_LS_KEY = 'ew-waka-net-settings-v1';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Synchronous fast read of lightweight UI settings so sliders/layout don't flicker on reload */
export function loadSettingsSync(): Pick<
  PersistedWorkspace,
  'warpSettings' | 'hull3D' | 'exportSettings' | 'layout'
> | null {
  try {
    const raw = localStorage.getItem(SETTINGS_LS_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Async read of full saved session including arbitrarily large uploaded SVG files */
export async function loadWorkspace(): Promise<PersistedWorkspace | null> {
  try {
    const db = await openDb();
    return await new Promise<PersistedWorkspace | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY);
      req.onsuccess = () => resolve((req.result as PersistedWorkspace) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return loadSettingsSync();
  }
}

/** Persist full workspace (SVGs + settings) to IndexedDB and lightweight settings to localStorage */
export async function saveWorkspace(data: PersistedWorkspace): Promise<void> {
  try {
    localStorage.setItem(
      SETTINGS_LS_KEY,
      JSON.stringify({
        warpSettings: data.warpSettings,
        hull3D: data.hull3D,
        exportSettings: data.exportSettings,
        layout: data.layout,
        updatedAt: Date.now(),
      })
    );
  } catch {
    // Ignore quota errors on localStorage; IndexedDB holds full payload
  }

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ ...data, updatedAt: Date.now() }, KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Best-effort persistence in restricted browsing contexts
  }
}
