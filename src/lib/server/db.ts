import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { accessSync, constants, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as appSchema from './schema/app.js';
import * as marketSchema from './schema/market.js';
import { seedApp, seedMarket } from './seed.js';
import { appFileOf, currentUserId } from './auth.js';
import { nameAutoGroups } from './groups.js';

/** Volumes (spec section 10): databases in /data, backups in /backups, raw provider answers in /raw. */
export const dataDir = resolve(process.env.DATA_DIR ?? 'data');
export const backupDir = resolve(process.env.BACKUP_DIR ?? join(dataDir, 'backups'));
export const rawDir = resolve(process.env.RAW_DIR ?? join(dataDir, 'raw'));
const migrationsDir = resolve(process.env.MIGRATIONS_DIR ?? 'drizzle');

export type AppDb = BetterSQLite3Database<typeof appSchema>;
export type MarketDb = BetterSQLite3Database<typeof marketSchema>;

function open<S extends Record<string, unknown>>(path: string, schema: S, folder: string) {
	const sqlite = new Database(path);
	// WAL is required: a long history load must not block the app (spec section 14)
	sqlite.pragma('journal_mode = WAL');
	sqlite.pragma('foreign_keys = ON');
	sqlite.pragma('busy_timeout = 5000');
	const db = drizzle(sqlite, { schema, casing: 'snake_case' });
	const journal = join(folder, 'meta', '_journal.json');
	if (!existsSync(journal)) throw new Error(`migrations not found in ${folder} (cwd ${process.cwd()}); set MIGRATIONS_DIR`);
	if (path !== ':memory:') backupBeforeMigrations(sqlite, journal, path);
	migrate(db, { migrationsFolder: folder });
	return { sqlite, db };
}

/** The journal is the value: copy a file before a schema change touches it. */
function backupBeforeMigrations(sqlite: Database.Database, journal: string, path: string) {
	const total = JSON.parse(readFileSync(journal, 'utf8')).entries.length as number;
	const has = sqlite.prepare("select 1 from sqlite_master where type = 'table' and name = '__drizzle_migrations'").get();
	if (!has) return; // a new, empty database
	const { n } = sqlite.prepare('select count(*) as n from __drizzle_migrations').get() as { n: number };
	if (n >= total) return;
	mkdirSync(backupDir, { recursive: true });
	const name = path.split(/[/\\]/).pop()!.replace(/\.db$/, '');
	const file = join(backupDir, `${name}-pre-migration-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
	sqlite.prepare('VACUUM INTO ?').run(file);
	console.log(`backup before ${total - n} migration(s): ${file}`);
}

export function openApp(path: string) {
	const a = open(path, appSchema, join(migrationsDir, 'app')) as { sqlite: Database.Database; db: AppDb };
	seedApp(a.db);
	nameAutoGroups(a.sqlite);
	return a;
}

export function openMarket(path: string) {
	const m = open(path, marketSchema, join(migrationsDir, 'market')) as { sqlite: Database.Database; db: MarketDb };
	// market data can always be fetched again: no fsync on every commit (safe with WAL; a power cut can lose only
	// the last commits). The monthly load wrote a security in 1–2 s on the NAS and held the server (20.11.2026).
	m.sqlite.pragma('synchronous = NORMAL');
	seedMarket(m.db);
	return m;
}

/**
 * One line per volume: who the process is, who owns the folder, whether it can write there. The usual
 * failure on the NAS is a volume the container user (1026:100) cannot write to — say so in the log.
 */
export function volumeReport(): { ok: boolean; lines: string[] } {
	const who = `uid ${process.getuid?.()} gid ${process.getgid?.()}`;
	let ok = true;
	const lines = [dataDir, backupDir, rawDir].map((dir) => {
		try {
			mkdirSync(dir, { recursive: true });
			const st = statSync(dir);
			let writable = true;
			try {
				accessSync(dir, constants.W_OK);
			} catch {
				writable = false;
				ok = false;
			}
			return `${dir}: owner ${st.uid}:${st.gid} mode ${(st.mode & 0o777).toString(8)} — ${writable ? 'writable' : 'NOT writable'} for ${who}`;
		} catch (e) {
			ok = false;
			return `${dir}: ${(e as Error).message} (${who})`;
		}
	});
	return { ok, lines };
}

const apps = new Map<number, ReturnType<typeof openApp>>();
let market: ReturnType<typeof openMarket> | undefined;

function ensureDir() {
	mkdirSync(dataDir, { recursive: true });
}

/**
 * The journal of the current user (owner's request 19.11.2026: each user has his own): the request's user from
 * the session, or the user a job runs as (auth.asUser). Outside both — the first user's journal.
 */
export function getApp() {
	const id = currentUserId() ?? 1;
	let a = apps.get(id);
	if (!a) {
		ensureDir();
		a = openApp(join(dataDir, appFileOf(id)));
		// a new journal gets the help texts at once
		appOpened?.(a.db);
		apps.set(id, a);
	}
	return a;
}

/** called when a user's journal is opened for the first time in this process (help texts are loaded into it) */
let appOpened: ((db: AppDb) => void) | undefined;
export const onAppOpened = (f: (db: AppDb) => void) => (appOpened = f);

export function getMarket() {
	if (!market) {
		ensureDir();
		market = openMarket(join(dataDir, 'market.db'));
	}
	return market;
}

/** On shutdown: close both files cleanly (the WAL is checkpointed). */
export function closeAll() {
	for (const d of [...apps.values(), market]) d?.sqlite.close();
	apps.clear();
	market = undefined;
}

export const getAppDb = (): AppDb => getApp().db;
export const getMarketDb = (): MarketDb => getMarket().db;
