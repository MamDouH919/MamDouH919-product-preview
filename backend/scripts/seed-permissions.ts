/**
 * Gives every store's `admin` and `super_admin` roles every permission there
 * is, so a newly added resource (offers, say) works for the store's admins
 * without anyone editing their role. Roles the store made itself are left
 * alone: what those may do is the store's call.
 *
 *   npm run seed:permissions                    # every store
 *   npm run seed:permissions -- <host> [<host>] # only these stores
 *   npm run seed:permissions -- --dry-run       # say what would change, change nothing
 *
 * Safe to run again: a role that already has everything is not touched. One
 * failing store is reported and the rest still run; the exit code is 1 if any failed.
 */
import 'dotenv/config';
import { TenantConnectionService } from '../src/common/helpers/dynamic-connection';
import { syncAdminRoles } from '../src/common/tenant/seed-tenant';

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const requested = args.filter((a) => !a.startsWith('--'));

  // Same tenant lookup the app does at boot: the platform registry when
  // PLATFORM_MONGO_URL is set, otherwise TENANT_MAP / src/config.json.
  const tenants = new TenantConnectionService();
  await tenants.onModuleInit();

  const unknown = requested.filter((host) => !tenants.getHosts().includes(host));
  if (unknown.length) {
    throw new Error(`Unknown tenant(s): ${unknown.join(', ')}. Known hosts: ${tenants.getHosts().join(', ') || 'none'}`);
  }
  // One host per store: an alias points at the same database.
  const hosts = requested.length ? requested : tenants.getStoreHosts();
  if (!hosts.length) throw new Error('No tenants configured.');

  console.log(`${dryRun ? '[dry run] ' : ''}Syncing admin roles on ${hosts.length} store(s)...`);
  const seen = new Set<string>();
  const failed: string[] = [];
  for (const host of hosts) {
    try {
      const db = await tenants.getConnection(host);
      const key = `${db.host}/${db.name}`;
      if (seen.has(key)) {
        console.log(`\n${host}: same database as a store above, skipped`);
        continue;
      }
      seen.add(key);
      const log: string[] = [];
      await syncAdminRoles(db, log, { dryRun });
      console.log(`\n${host}:`);
      log.forEach((line) => console.log(`  ${line}`));
      await db.close();
    } catch (err) {
      failed.push(host);
      console.error(`\n${host}: FAILED — ${(err as Error).message}`);
    }
  }

  await tenants.onModuleDestroy();
  console.log(`\nDone: ${hosts.length - failed.length} ok, ${failed.length} failed${failed.length ? ` (${failed.join(', ')})` : ''}.`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error('Seeding permissions failed:', err);
  process.exit(1);
});
