import { Connection, Types } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { User, UserSchema } from '../../auth/schemas/user.schema';
import { Role, RoleSchema } from '../../roles/schemas/role.schema';
import { Resource } from '../../roles/enums/resource.enum';
import { Action } from '../../roles/enums/action.enum';
import { Permission } from '../../roles/dto/role.dto';
import { ADMIN_ROLE, SUPER_ADMIN_ROLE, missingPermissions } from '../../roles/permissions.util';

/** Every action on every resource: what the store's `admin` and `super_admin` roles hold. */
export function allPermissions() {
  return Object.values(Resource).map((resource) => ({ resource, actions: Object.values(Action) }));
}

/** What `held` lacks of every permission, as "action on resource" strings. */
export function missingFromAll(held: readonly Permission[] | undefined): string[] {
  return missingPermissions(held, allPermissions());
}

/**
 * Gives the `admin` and `super_admin` roles every permission there is,
 * creating either one that doesn't exist. Run after adding a resource, so the
 * store's admins can use it without anyone editing their role. With `dryRun`
 * it only reports what would change. Appends what it did to `log`.
 */
export async function syncAdminRoles(
  connection: Connection,
  log: string[],
  { dryRun = false }: { dryRun?: boolean } = {},
): Promise<{ admin: { _id: Types.ObjectId } | null; superAdmin: { _id: Types.ObjectId } | null }> {
  const roleModel = connection.model(Role.name, RoleSchema);
  const permissions = allPermissions();

  const sync = async (name: string, label: string) => {
    const existing = await roleModel.findOne({ name }).lean().exec();
    if (!existing) {
      log.push(`${label} role ${dryRun ? 'would be created' : 'created'}`);
      return dryRun ? null : roleModel.create({ name, permissions });
    }
    const missing = missingFromAll(existing.permissions);
    if (!missing.length) {
      log.push(`${label} role already has every permission`);
      return existing;
    }
    log.push(`${label} role ${dryRun ? 'would gain' : 'gained'}: ${missing.join(', ')}`);
    if (dryRun) return existing;
    return roleModel.findOneAndUpdate({ name }, { permissions }, { returnDocument: 'after' }).exec();
  };

  return { admin: await sync(ADMIN_ROLE, 'Admin'), superAdmin: await sync(SUPER_ADMIN_ROLE, 'Super Admin') };
}

export interface SeedUser {
  name: string;
  email: string;
  password: string;
}

export interface SeedOptions {
  admin: SeedUser;
  superAdmin?: SeedUser;
}

/**
 * Gives a store database its `admin` and `super_admin` roles (every permission,
 * refreshed on each run) and creates the admin users that don't exist yet.
 * Safe to run again: an existing user is left as it is. Returns what it did.
 */
export async function seedTenant(connection: Connection, options: SeedOptions): Promise<string[]> {
  const userModel = connection.model(User.name, UserSchema);
  const log: string[] = [];

  const createUser = async (user: SeedUser, roleId: Types.ObjectId, isSuper: boolean, label: string) => {
    if (await userModel.exists({ email: user.email })) {
      log.push(`${label} user already exists (${user.email})`);
      return;
    }
    await userModel.create({
      name: user.name,
      email: user.email,
      password: await bcrypt.hash(user.password, 10),
      isVerified: true,
      isSuper,
      roleId,
    });
    log.push(`${label} user created (${user.email})`);
  };

  const { admin: adminRole, superAdmin: superAdminRole } = await syncAdminRoles(connection, log);

  await createUser(options.admin, adminRole!._id, false, 'Admin');
  if (options.superAdmin) {
    await createUser(options.superAdmin, superAdminRole!._id, true, 'Super Admin');
  }

  return log;
}
