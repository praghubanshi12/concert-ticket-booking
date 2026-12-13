// No app config imported here, so the test setup can build its URL from the same .env keys.
export interface DatabaseTarget {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

// process.loadEnvFile does not expand ${VAR}, so the URL is assembled here instead of in .env.
// Encoding matters: a password such as "admin!123!" or one with "@" would otherwise break the URL.
export function buildDatabaseUrl(target: DatabaseTarget): string {
  const user = encodeURIComponent(target.user);
  const password = encodeURIComponent(target.password);
  const database = encodeURIComponent(target.database);
  return `postgres://${user}:${password}@${target.host}:${target.port}/${database}`;
}
