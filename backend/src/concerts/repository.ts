import { pool } from "../db/pool.js";

export async function concertExists(concertId: number): Promise<boolean> {
  const result = await pool.query("SELECT 1 FROM concerts WHERE id = $1", [
    concertId,
  ]);
  return result.rowCount !== 0;
}
