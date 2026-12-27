import { openDatabase, SqliteStore } from '../../src/storage/sqliteStore';

const [file, name] = process.argv.slice(2);
const store = new SqliteStore<{ items: string[] }>(openDatabase(file), 'doc', () => ({ items: [] }));
for (let i = 0; i < 50; i++) store.update((d) => d.items.push(`${name}-${i}`));
