import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

/**
 * A real Postgres (PGlite, in process) behind the same tagged-template shape
 * the Neon driver exposes. The unit tests that fake the database can only show
 * that the code makes the decision it was written to make; these show that the
 * SQL itself is something Postgres accepts and that it behaves that way.
 */
export interface TestDb {
	pg: PGlite;
	sql: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown[]>;
}

export async function createTestDb(): Promise<TestDb> {
	const pg = await PGlite.create();
	await pg.exec(await readFile("db/schema.sql", "utf8"));
	const sql = async (strings: TemplateStringsArray, ...values: unknown[]) => {
		const text = strings.reduce((query, part, i) => `${query}$${i}${part}`);
		return (await pg.query(text, values)).rows;
	};
	return { pg, sql };
}

/** What production looked like before the lead guards: main's schema, no new objects. */
export async function downgradeToPreGuardSchema(pg: PGlite): Promise<void> {
	await pg.exec(`
		ALTER TABLE shop_leads DROP COLUMN IF EXISTS send_count;
		ALTER TABLE shop_leads DROP COLUMN IF EXISTS last_send_at;
		ALTER TABLE shop_leads DROP COLUMN IF EXISTS confirmed_at;
		DROP TABLE IF EXISTS shop_rate_limit;
		DROP TABLE IF EXISTS shop_inbound_forwards;
	`);
}

export async function columnsOf(pg: PGlite, table: string): Promise<string[]> {
	const result = await pg.query<{ column_name: string }>(
		`SELECT column_name FROM information_schema.columns WHERE table_name = $1 ORDER BY column_name`,
		[table],
	);
	return result.rows.map((row) => row.column_name);
}
