import { splitLocale } from "@/lib/locales";

/** What the store is sold as; set on the platform, never by the store. Mirrors the API's StorePlan. */
export type StorePlan = "catalog" | "orders" | "stock" | "full";

/** The parts of the system a plan switches on. Products and the website are always on. */
export type StoreModule = "orders" | "inventory" | "finance" | "team" | "online_payments";

/**
 * What a store gets when its settings haven't said otherwise — the API's default plan.
 * "team" (users and roles) is a paid add-on the platform switches on per store, so it is never assumed.
 */
export const ALL_MODULES: readonly StoreModule[] = ["orders", "inventory", "finance"];

/**
 * Routes that need modules, matched as a prefix of the path after the locale.
 * The API answers 404 to these on a store without them; this keeps the site
 * and dashboard from offering a page that would only fail.
 */
const ROUTE_MODULES: [string, StoreModule[]][] = [
    // Storefront
    ["/cart", ["orders"]],
    ["/checkout", ["orders"]],
    ["/orders", ["orders"]],
    ["/account", ["orders"]],
    ["/offers", ["orders"]],
    ["/track", ["orders"]],
    ["/cart-reminders", ["orders"]],
    // Dashboard
    ["/admin/orders", ["orders"]],
    ["/admin/returns", ["orders"]],
    ["/admin/cash-flow", ["orders"]],
    ["/admin/refunds", ["orders", "finance"]],
    ["/admin/coupons", ["orders"]],
    ["/admin/offers", ["orders"]],
    ["/admin/customers", ["orders"]],
    ["/admin/couriers", ["orders", "finance"]],
    ["/admin/price-list", ["orders"]],
    ["/admin/inventory", ["inventory"]],
    ["/admin/purchases", ["inventory", "finance"]],
    ["/admin/suppliers", ["inventory", "finance"]],
    ["/admin/chart-of-accounts", ["finance"]],
    ["/admin/journal", ["finance"]],
    ["/admin/ledger", ["finance"]],
    ["/admin/reports", ["finance"]],
    ["/admin/money-accounts", ["finance"]],
    ["/admin/expenses", ["finance"]],
    ["/admin/books", ["finance"]],
    ["/admin/users", ["team"]],
    ["/admin/roles", ["team"]],
    ["/admin/settings/payments", ["online_payments"]],
];

/** The modules a path needs. Takes it with or without the leading locale ("/ar/admin/orders" or "/admin/orders"). */
export function requiredModules(pathname: string): StoreModule[] {
    const { locale, rest } = splitLocale(pathname);
    const path = locale ? rest || "/" : pathname;
    const match = ROUTE_MODULES.find(([prefix]) => path === prefix || path.startsWith(prefix + "/"));
    return match?.[1] ?? [];
}
