// Optional cloud save (Turso, free). Used when TURSO_URL is set, so data survives restarts on hosts with temporary disks.
const url = process.env.TURSO_URL;
const lib = url && /^file:/.test(url) ? '@libsql/client' : '@libsql/client/web';
module.exports = {
  enabled: !!url,
  client: () => require(lib).createClient({ url, authToken: process.env.TURSO_TOKEN }),
};
