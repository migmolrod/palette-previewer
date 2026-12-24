import { computed, effect, inject, Service, signal, untracked } from '@angular/core';
import { BACKUP_FILE_NAME, BACKUP_FOLDERS, type BackupFolder } from './backup-folder';
import { PaletteLibrary } from './palette-library';

/**
 * - `off`: no folder chosen.
 * - `on`: the folder holds every saved palette (or is about to).
 * - `paused`: the browser wants the user to allow access again.
 * - `failed`: the last attempt failed; the next save, or {@link PaletteBackup.resume}, retries.
 */
export type BackupState = 'off' | 'on' | 'paused' | 'failed';

/**
 * Keeps a copy of the library in a folder on disk, updated after every change. The copy is
 * merged, never just overwritten: palettes only it has (e.g. after clearing the browser's data)
 * come back to the library, and only deleting a palette here removes it there.
 */
@Service()
export class PaletteBackup {
  private readonly library = inject(PaletteLibrary);
  private readonly folders = inject(BACKUP_FOLDERS);

  readonly supported = this.folders.supported;

  private readonly folder = signal<BackupFolder | null>(null);
  readonly folderName = computed(() => this.folder()?.name ?? null);

  private readonly currentState = signal<BackupState>('off');
  readonly state = this.currentState.asReadonly();
  /** Why the last attempt failed. */
  readonly error = signal('');

  /** Syncs run one at a time, in order. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor() {
    this.queue = this.restore();
    let first = true;
    effect(() => {
      this.library.palettes();
      // Loading the page is not a change, nor a user gesture that allows asking for access.
      if (first) first = false;
      else untracked(() => void this.sync(true));
    });
  }

  /**
   * Asks for a folder and backs up to it. Resolves to how many palettes its backup file brought
   * into the library, or `null` when cancelled or failed.
   */
  async connect(): Promise<number | null> {
    let folder: BackupFolder | null;
    try {
      folder = await this.folders.pick();
    } catch (error) {
      this.fail(error);
      return null;
    }
    if (!folder) return null;
    this.folder.set(folder);
    // Deleted before this folder was in use: not a reason to remove them from its backup.
    this.library.forgetDeleted(this.library.deletedIds());
    return this.sync(true);
  }

  /** Tries again, asking for access if needed. Resolves like {@link connect}. */
  resume(): Promise<number | null> {
    return this.sync(true);
  }

  /** Stops backing up; the backup file stays in the folder. */
  async disconnect(): Promise<void> {
    this.folder.set(null);
    this.currentState.set('off');
    await this.folders.forget().catch(() => undefined);
  }

  /** Resolves once the pending work is done. */
  async settled(): Promise<void> {
    await this.queue;
  }

  private async restore(): Promise<void> {
    try {
      const folder = await this.folders.load();
      if (!folder || this.folder()) return;
      this.folder.set(folder);
      await this.run(false);
    } catch (error) {
      this.fail(error);
    }
  }

  private sync(ask: boolean): Promise<number | null> {
    const result = this.queue.then(() => this.run(ask));
    this.queue = result;
    return result;
  }

  private async run(ask: boolean): Promise<number | null> {
    const folder = this.folder();
    if (!folder) return null;
    try {
      const allowed = await folder.allowed(ask);
      if (this.folder() !== folder) return null;
      if (!allowed) {
        this.currentState.set('paused');
        return null;
      }
      const stored = await folder.read();
      if (this.folder() !== folder) return null;
      const deleted = this.library.deletedIds();
      const merge = this.library.mergeBackup(stored);
      if (!merge) {
        throw new Error(`${BACKUP_FILE_NAME} in this folder is not a palette file`);
      }
      if (merge.text !== stored) await folder.write(merge.text);
      if (this.folder() !== folder) return null;
      this.library.forgetDeleted(deleted);
      this.currentState.set('on');
      return merge.restored;
    } catch (error) {
      if (this.folder() === folder) this.fail(error);
      return null;
    }
  }

  private fail(error: unknown): void {
    this.error.set(error instanceof Error ? error.message : String(error));
    this.currentState.set('failed');
  }
}
