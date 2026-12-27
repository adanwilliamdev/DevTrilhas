import * as fs from 'node:fs';
import * as path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { GeoError, StorageError } from '../errors';
import { Logger } from '../logger';
import { Store } from './store';

/** Abre (ou cria) o banco de dados. Dados apagados são sobrescritos (`secure_delete`). */
export function openDatabase(file: string): DatabaseSync {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // getBuiltinModule: o resolvedor do Jest 29 não reconhece "node:sqlite".
    const sqlite = process.getBuiltinModule('node:sqlite');
    const db = new sqlite.DatabaseSync(file);
    fs.chmodSync(file, 0o600);
    db.exec('PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
    db.exec('CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    return db;
  } catch (error) {
    throw new StorageError(`Falha ao abrir o banco de dados ${file}`, { cause: String(error) });
  }
}

/** Um documento JSON por chave, atualizado em transação (o SQLite libera o lock se o processo morrer). */
export class SqliteStore<T> implements Store<T> {
  constructor(
    private readonly db: DatabaseSync,
    private readonly key: string,
    private readonly initial: () => T
  ) {}

  read(): T {
    try {
      const row = this.db.prepare('SELECT value FROM state WHERE key = ?').get(this.key) as { value: string } | undefined;
      return row ? (JSON.parse(row.value) as T) : this.initial();
    } catch (error) {
      throw new StorageError(`Falha ao ler "${this.key}"`, { cause: String(error) });
    }
  }

  update<R>(mutator: (draft: T) => R): R {
    try {
      this.db.exec('BEGIN IMMEDIATE');
      try {
        const draft = this.read();
        const result = mutator(draft);
        this.write(draft);
        this.db.exec('COMMIT');
        return result;
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
    } catch (error) {
      if (error instanceof GeoError) throw error;
      throw new StorageError(`Falha ao gravar "${this.key}"`, { cause: String(error) });
    }
  }

  /** Importa o arquivo JSON de versões anteriores uma única vez e o remove (contém dados pessoais). */
  importLegacy(file: string, logger: Logger): void {
    if (!fs.existsSync(file)) return;
    const exists = (): boolean => Boolean(this.db.prepare('SELECT 1 FROM state WHERE key = ?').get(this.key));
    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (exists()) {
        logger.warn('arquivo antigo ignorado; confira e apague manualmente', { file });
        this.db.exec('ROLLBACK');
        return;
      }
      const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('formato inesperado');
      this.write(parsed as T);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw new StorageError(`Falha ao migrar ${file}. O arquivo foi mantido.`, { cause: String(error) });
    }
    fs.rmSync(file, { force: true });
    logger.info('dados migrados para o SQLite', { file });
  }

  private write(value: T): void {
    this.db
      .prepare('INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(this.key, JSON.stringify(value));
  }
}
