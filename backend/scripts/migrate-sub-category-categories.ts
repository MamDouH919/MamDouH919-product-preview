/**
 * A sub-category can now belong to several categories: `category` (one id)
 * became `categories` (a list). This copies each old value into the list.
 *
 *   npm run migrate-sub-category-categories -- <host>           # report what would change
 *   npm run migrate-sub-category-categories -- <host> --apply   # write it
 *
 * Safe to run again: sub-categories that already have `categories` are skipped.
 */
import 'dotenv/config';
import { TenantConnectionService } from '../src/common/helpers/dynamic-connection';
import { SubCategory, SubCategorySchema } from '../src/sub-categories/schemas/sub-category.schema';

async function run() {
  const args = process.argv.slice(2);
  const host = args.find((a) => !a.startsWith('--'));
  const apply = args.includes('--apply');
  if (!host) throw new Error('Usage: npm run migrate-sub-category-categories -- <host> [--apply]');

  const tenants = new TenantConnectionService();
  await tenants.onModuleInit();
  if (!tenants.getHosts().includes(host)) {
    throw new Error(`Unknown tenant "${host}". Known hosts: ${tenants.getHosts().join(', ') || 'none'}`);
  }
  const connection = await tenants.getConnection(host);
  const model = connection.model(SubCategory.name, SubCategorySchema);

  // Read the raw documents: the schema no longer declares `category`.
  const docs = await model.collection.find({ category: { $exists: true } }).toArray();
  let changed = 0;
  for (const doc of docs) {
    const existing = Array.isArray(doc.categories) ? doc.categories : [];
    if (existing.length) continue;
    changed++;
    console.log(`${apply ? 'Updating' : 'Would update'} ${doc.slug} (${String(doc._id)})`);
    if (apply) {
      await model.collection.updateOne({ _id: doc._id }, { $set: { categories: [doc.category] }, $unset: { category: '' } });
    }
  }
  console.log(`${changed} sub-categor${changed === 1 ? 'y' : 'ies'} ${apply ? 'updated' : 'to update'}.`);
  await connection.close();
  await tenants.onModuleDestroy();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
