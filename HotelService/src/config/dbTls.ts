/**
 * How the connection to MySQL is encrypted, from DB_TLS. Shared by the app
 * (src/db/models/sequelize.ts) and sequelize-cli (src/config/db.config.js,
 * which loads TypeScript through ts-node).
 *   "false" (default): no TLS, for a local MySQL
 *   "skip-verify": TLS without checking the certificate, for a MySQL on a
 *                  private network using its auto-generated self-signed one
 *   "true": TLS with the certificate checked against the system CAs and the
 *           database host name
 * MySQL 8.4 signs users in with caching_sha2_password, which needs TLS (or an
 * insecure key exchange) the first time a user connects.
 */
export function dbTlsOptions(mode: string | undefined) {
  const value = mode === undefined || mode === "" ? "false" : mode;
  if (value === "false") return undefined;
  if (value === "skip-verify") return { ssl: { rejectUnauthorized: false } };
  // verifyIdentity also checks the certificate is for this host; mysql2 skips that otherwise
  if (value === "true") return { ssl: { rejectUnauthorized: true, verifyIdentity: true } };
  throw new Error(`DB_TLS must be false, skip-verify or true, got "${mode}"`);
}
