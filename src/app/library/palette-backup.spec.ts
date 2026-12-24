import { TestBed } from '@angular/core/testing';
import { DEFAULT_ACCENT_PARAMS } from '../tools/accent/generate-from-accent';
import { BACKUP_FOLDERS, type BackupFolder } from './backup-folder';
import { CLOCK, ID_GENERATOR } from './clock';
import { PaletteBackup } from './palette-backup';
import { PaletteLibrary } from './palette-library';
import { PALETTE_FILE_FORMAT, parsePaletteFile } from './palette-record';

describe('PaletteBackup', () => {
  let time: string;
  let ids: number;
  let file: string | null;
  let writes: number;
  let allowed: boolean;
  let grantOnAsk: boolean;
  let writeError: Error | null;
  let remembered: BackupFolder | null;
  let picked: BackupFolder | null;

  const folder: BackupFolder = {
    name: 'palettes',
    allowed: async (ask) => (allowed ||= ask && grantOnAsk),
    read: async () => file,
    write: async (text) => {
      if (writeError) throw writeError;
      file = text;
      writes++;
    },
  };

  /** A page load: new services over the same browser storage and folder. */
  async function visit() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: CLOCK, useValue: () => time },
        { provide: ID_GENERATOR, useValue: () => `id-${++ids}` },
        {
          provide: BACKUP_FOLDERS,
          useValue: {
            supported: true,
            load: async () => remembered,
            pick: async () => (remembered = picked ?? remembered) && picked,
            forget: async () => void (remembered = null),
          },
        },
      ],
    });
    const library = TestBed.inject(PaletteLibrary);
    const backup = TestBed.inject(PaletteBackup);
    const settle = async () => {
      TestBed.tick();
      await backup.settled();
      TestBed.tick();
      await backup.settled();
    };
    await settle();
    return { library, backup, settle };
  }

  const names = () => parsePaletteFile(file ?? '')?.palettes.map((record) => record.name);

  beforeEach(() => {
    localStorage.clear();
    time = '2026-10-01T10:00:00.000Z';
    ids = 0;
    file = null;
    writes = 0;
    allowed = true;
    grantOnAsk = true;
    writeError = null;
    remembered = null;
    picked = folder;
  });

  it('should do nothing until a folder is chosen', async () => {
    const { library, backup, settle } = await visit();
    library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await settle();
    expect(backup.state()).toBe('off');
    expect(file).toBeNull();
    picked = null;
    expect(await backup.connect()).toBeNull();
    expect(backup.state()).toBe('off');
  });

  it('should write the library on connecting and after every change', async () => {
    const { library, backup, settle } = await visit();
    const { id } = library.create('Ember', DEFAULT_ACCENT_PARAMS);
    expect(await backup.connect()).toBe(0);
    expect(backup.state()).toBe('on');
    expect(names()).toEqual(['Ember']);
    library.create('Ocean', DEFAULT_ACCENT_PARAMS);
    library.rename(id, 'Coal');
    await settle();
    expect(names()).toEqual(['Coal', 'Ocean']);
    library.delete(id);
    await settle();
    expect(names()).toEqual(['Ocean']);
  });

  it('should keep backing up on later visits, without rewriting an up-to-date file', async () => {
    const first = await visit();
    first.library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await first.backup.connect();
    const before = writes;
    const { library, backup, settle } = await visit();
    expect(backup.state()).toBe('on');
    expect(writes).toBe(before);
    library.create('Ocean', DEFAULT_ACCENT_PARAMS);
    await settle();
    expect(names()).toEqual(['Ember', 'Ocean']);
  });

  it('should restore the library when the browser lost it, not empty the backup', async () => {
    const first = await visit();
    first.library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await first.backup.connect();
    localStorage.clear();
    const { library } = await visit();
    expect(library.palettes().map((record) => record.name)).toEqual(['Ember']);
    expect(names()).toEqual(['Ember']);
  });

  it('should merge a folder used from elsewhere, keeping the newest copy of each', async () => {
    const other = await visit();
    const { id } = other.library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await other.backup.connect();
    const shared = localStorage.getItem('palette-previewer.library')!;

    time = '2026-10-02T10:00:00.000Z';
    other.library.rename(id, 'Newer ember');
    other.library.create('Theirs', DEFAULT_ACCENT_PARAMS);
    await other.settle();

    localStorage.clear();
    localStorage.setItem('palette-previewer.library', shared);
    remembered = null;
    const here = await visit();
    here.library.create('Ours', DEFAULT_ACCENT_PARAMS);
    expect(await here.backup.connect()).toBe(2);
    expect(names()).toEqual(['Newer ember', 'Ours', 'Theirs']);
    expect(here.library.palettes().map((record) => record.name)).toEqual(names());
  });

  it('should not take palettes deleted before connecting out of the backup', async () => {
    const first = await visit();
    const { id } = first.library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await first.backup.connect();
    await first.backup.disconnect();
    first.library.delete(id);
    await first.settle();
    expect(names()).toEqual(['Ember']);
    expect(await first.backup.connect()).toBe(1);
    expect(names()).toEqual(['Ember']);
  });

  it('should pause without permission and catch up, deletions included, once granted', async () => {
    const first = await visit();
    const { id } = first.library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await first.backup.connect();
    allowed = false;
    grantOnAsk = false;
    const second = await visit();
    expect(second.backup.state()).toBe('paused');
    second.library.delete(id);
    second.library.create('Ocean', DEFAULT_ACCENT_PARAMS);
    await second.settle();
    expect(second.backup.state()).toBe('paused');
    expect(names()).toEqual(['Ember']);

    const third = await visit();
    expect(third.backup.state()).toBe('paused');
    grantOnAsk = true;
    await third.backup.resume();
    expect(third.backup.state()).toBe('on');
    expect(names()).toEqual(['Ocean']);
  });

  it('should ask for permission again when saving', async () => {
    const first = await visit();
    await first.backup.connect();
    allowed = false;
    const { library, backup, settle } = await visit();
    expect(backup.state()).toBe('paused');
    library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await settle();
    expect(backup.state()).toBe('on');
    expect(names()).toEqual(['Ember']);
  });

  it('should report failures and retry', async () => {
    const { library, backup, settle } = await visit();
    writeError = new Error('Disk full');
    await backup.connect();
    expect(backup.state()).toBe('failed');
    expect(backup.error()).toBe('Disk full');
    writeError = null;
    library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await settle();
    expect(backup.state()).toBe('on');
    expect(names()).toEqual(['Ember']);
  });

  it('should never overwrite a file it cannot read, nor drop entries of newer versions', async () => {
    file = '<<<<<<< HEAD';
    const { library, backup, settle } = await visit();
    library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await backup.connect();
    expect(backup.state()).toBe('failed');
    expect(file).toBe('<<<<<<< HEAD');

    const newer = { id: 'future', schemaVersion: 99 };
    file = JSON.stringify({ format: PALETTE_FILE_FORMAT, palettes: [newer] });
    await backup.resume();
    await settle();
    expect(JSON.parse(file).palettes).toContainEqual(newer);
    expect(names()).toEqual(['Ember']);
  });

  it('should stop writing once disconnected', async () => {
    const { library, backup, settle } = await visit();
    await backup.connect();
    const before = file;
    await backup.disconnect();
    library.create('Ember', DEFAULT_ACCENT_PARAMS);
    await settle();
    expect(backup.state()).toBe('off');
    expect(file).toBe(before);
    expect((await visit()).backup.state()).toBe('off');
  });
});
