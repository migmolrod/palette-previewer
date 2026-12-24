import { DOCUMENT } from '@angular/common';
import { inject, InjectionToken } from '@angular/core';

export const BACKUP_FILE_NAME = 'palette-library.json';

/** A folder on disk holding the backup file. */
export interface BackupFolder {
  readonly name: string;
  /**
   * Whether the page may write to the folder. With `ask`, the browser may show a prompt, which
   * it only allows right after a user gesture; otherwise the answer is `false`.
   */
  allowed(ask: boolean): Promise<boolean>;
  /** Contents of the backup file; `null` when there is none yet. */
  read(): Promise<string | null>;
  /** Replaces the backup file as a whole: a failed write leaves the previous one. */
  write(text: string): Promise<void>;
}

/** Picks the backup folder and remembers it across visits. */
export interface BackupFolders {
  /** Whether the browser can write to folders (Chromium-based ones). */
  readonly supported: boolean;
  /** The remembered folder, if any. */
  load(): Promise<BackupFolder | null>;
  /** Asks the user for a folder and remembers it; `null` when they cancel. */
  pick(): Promise<BackupFolder | null>;
  forget(): Promise<void>;
}

/** Replaced in tests by an in-memory folder. */
export const BACKUP_FOLDERS = new InjectionToken<BackupFolders>('BACKUP_FOLDERS', {
  factory: () => browserFolders(inject(DOCUMENT).defaultView),
});

/** The parts of the File System Access API missing from TypeScript's DOM types. */
interface PermissionDescriptor {
  readonly mode: 'readwrite';
}

type DirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission(descriptor: PermissionDescriptor): Promise<PermissionState>;
  requestPermission(descriptor: PermissionDescriptor): Promise<PermissionState>;
};

type PickerWindow = Window & {
  showDirectoryPicker(
    options: PermissionDescriptor & { readonly id: string },
  ): Promise<DirectoryHandle>;
};

const READ_WRITE: PermissionDescriptor = { mode: 'readwrite' };

function canPickFolders(window: Window | null): window is PickerWindow {
  return window !== null && 'showDirectoryPicker' in window;
}

function browserFolders(window: Window | null): BackupFolders {
  return {
    supported: canPickFolders(window),
    async load() {
      if (!canPickFolders(window)) return null;
      const handle = await withHandles('readonly', (handles) => handles.get(HANDLE_KEY));
      return handle ? toFolder(handle as DirectoryHandle) : null;
    },
    async pick() {
      if (!canPickFolders(window)) return null;
      let handle: DirectoryHandle;
      try {
        handle = await window.showDirectoryPicker({ ...READ_WRITE, id: 'palette-backup' });
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return null;
        throw error;
      }
      await withHandles('readwrite', (handles) => handles.put(handle, HANDLE_KEY));
      return toFolder(handle);
    },
    async forget() {
      await withHandles('readwrite', (handles) => handles.delete(HANDLE_KEY));
    },
  };
}

function toFolder(handle: DirectoryHandle): BackupFolder {
  return {
    name: handle.name,
    async allowed(ask) {
      if ((await handle.queryPermission(READ_WRITE)) === 'granted') return true;
      if (!ask) return false;
      try {
        return (await handle.requestPermission(READ_WRITE)) === 'granted';
      } catch {
        return false; // No recent user gesture.
      }
    },
    async read() {
      try {
        const file = await handle.getFileHandle(BACKUP_FILE_NAME);
        return await (await file.getFile()).text();
      } catch (error) {
        // A missing folder is also NotFoundError; writing then fails and reports it.
        if (error instanceof DOMException && error.name === 'NotFoundError') return null;
        throw error;
      }
    },
    async write(text) {
      const file = await handle.getFileHandle(BACKUP_FILE_NAME, { create: true });
      const writable = await file.createWritable();
      try {
        await writable.write(text);
      } catch (error) {
        await writable.abort();
        throw error;
      }
      await writable.close();
    },
  };
}

// Folder handles can only be stored in IndexedDB: localStorage takes just text.
const DATABASE = 'palette-previewer';
const HANDLE_STORE = 'handles';
const HANDLE_KEY = 'backup-folder';

async function withHandles<T>(
  mode: IDBTransactionMode,
  action: (handles: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const opening = indexedDB.open(DATABASE, 1);
  opening.onupgradeneeded = () => opening.result.createObjectStore(HANDLE_STORE);
  const database = await settled(opening);
  try {
    return await settled(
      action(database.transaction(HANDLE_STORE, mode).objectStore(HANDLE_STORE)),
    );
  } finally {
    database.close();
  }
}

function settled<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
