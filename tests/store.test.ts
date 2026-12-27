import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { createServices } from '../src/container';
import { loadConfig } from '../src/config';
import { silentLogger } from '../src/logger';
import { StorageError } from '../src/errors';
import { openDatabase, SqliteStore } from '../src/storage/sqliteStore';
import { MemoryStore } from '../src/storage/store';

interface Doc { items: string[] }

describe('stores', () => {
  let dir = '';
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'geo-store-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('MemoryStore é transacional: erro no mutator descarta as mudanças', () => {
    const store = new MemoryStore<Doc>({ items: [] });
    store.update((d) => d.items.push('a'));
    expect(() => store.update((d) => { d.items.push('b'); throw new Error('boom'); })).toThrow('boom');
    expect(store.read().items).toEqual(['a']);
  });

  const open = (file = path.join(dir, 'devtrilhas.db')) => {
    const db = openDatabase(file);
    return { db, store: new SqliteStore<Doc>(db, 'doc', () => ({ items: [] })) };
  };

  test('SqliteStore persiste e é visto por outra conexão', () => {
    const a = open();
    const b = open();
    a.store.update((d) => d.items.push('a'));
    b.store.update((d) => d.items.push('b'));
    expect(a.store.read().items).toEqual(['a', 'b']);
  });

  test('SqliteStore não grava quando o mutator falha e libera o lock', () => {
    const { store } = open();
    expect(() => store.update((d) => { d.items.push('x'); throw new Error('boom'); })).toThrow(StorageError);
    expect(store.read().items).toEqual([]);
    open().store.update((d) => d.items.push('y'));
    expect(store.read().items).toEqual(['y']);
  });

  test('erros de leitura viram StorageError', () => {
    const { db, store } = open();
    db.prepare('INSERT INTO state (key, value) VALUES (?, ?)').run('doc', '{ quebrado');
    expect(() => store.read()).toThrow(StorageError);
  });

  test('arquivo que não é um banco gera StorageError', () => {
    const file = path.join(dir, 'devtrilhas.db');
    fs.writeFileSync(file, 'isto não é um banco SQLite'.repeat(20));
    expect(() => open(file)).toThrow(StorageError);
  });

  test('JSON antigo corrompido é mantido', () => {
    const file = path.join(dir, 'doc.json');
    fs.writeFileSync(file, '{ quebrado');
    expect(() => open().store.importLegacy(file, silentLogger)).toThrow('migrar');
    expect(fs.readFileSync(file, 'utf8')).toBe('{ quebrado');
  });

  test('gravações simultâneas de vários processos não se perdem', async () => {
    const file = path.join(dir, 'devtrilhas.db');
    const writer = path.join(__dirname, 'fixtures', 'writer.ts');
    const run = (name: string) => promisify(execFile)(process.execPath, ['--import', 'tsx', writer, file, name]);
    await Promise.all(['a', 'b', 'c', 'd'].map(run));
    const { items } = open().store.read();
    expect(items).toHaveLength(200);
    expect(new Set(items).size).toBe(200);
  }, 30_000);

  test('segredo: se outro processo já criou o secret.key, ele é reutilizado (nunca sobrescrito)', () => {
    const secretFile = path.join(dir, 'secret.key');
    fs.writeFileSync(secretFile, 'segredo-ja-existente-0123456789\n');
    const config = loadConfig({ DEVTRILHAS_DATA_DIR: dir, DEVTRILHAS_LOG_LEVEL: 'silent' });
    createServices(config, silentLogger);
    expect(fs.readFileSync(secretFile, 'utf8').trim()).toBe('segredo-ja-existente-0123456789');
  });

  test('createServices persiste progresso e certificados entre execuções, com o mesmo segredo', () => {
    const config = loadConfig({ DEVTRILHAS_DATA_DIR: dir, DEVTRILHAS_LOG_LEVEL: 'silent' });
    const first = createServices(config, silentLogger);
    first.progress.completeModule('Ana Costa', 'java-sintaxe-basica');
    const id = first.certificates.issueCertificate('Ana Costa', 'java').certificate.id;

    const second = createServices(config, silentLogger);
    expect(second.progress.getProgress('Ana Costa').user.xp).toBe(60);
    expect(second.certificates.verify(id).status).toBe('valid');
    expect(fs.existsSync(path.join(dir, 'secret.key'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'certificates', `${id}.html`))).toBe(true);
  });
});
