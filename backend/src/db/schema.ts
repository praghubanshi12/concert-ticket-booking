import { readFile } from "node:fs/promises";
import type pg from "pg";

// Resolved next to this module: src/db under tsx, dist/db after the build copies schema.sql.
const schemaFile = new URL("./schema.sql", import.meta.url);

// Takes any client and imports no app config, so the test global setup can reuse it.
export async function applySchema(client: pg.ClientBase): Promise<void> {
  const sql = await readFile(schemaFile, "utf8");
  await client.query(sql);
}
