
import { useMemo } from "react";
import {
    CircleHelp,
    LayoutGrid,
    MonitorSmartphone,
    Package,
    Settings,
    ShoppingCart,
    Truck,
    Users,
    Wallet,
    Warehouse,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStoreModules } from "@/Hooks/useStoreModules";
import { usePermissions } from "@/Hooks/usePermissions";

export interface LinkItem {
    primary: string;
    /** Route under the locale, e.g. "/admin/orders". Groups have none. */
    pathname?: string;
    icon?: React.ElementType;
    /** Sub-links; an item with children renders as a collapsible group. */
    children?: LinkItem[];
    /** Match only the exact path (for "/admin", which prefixes every route). */
    exact?: boolean;
}

export const useLinksList = () => {
    const { t } = useTranslation()
    const { allows, has } = useStoreModules()
    const { canOpen } = usePermissions()

    const linksList: LinkItem[] = useMemo(() => [
        {
            primary: t("dashboard"),
            pathname: "/admin",
            icon: LayoutGrid,
            exact: true,
        },
        {
            primary: t("navSales"),
            icon: ShoppingCart,
            children: [
                { primary: t("orders"), pathname: "/admin/orders" },
                { primary: t("returns"), pathname: "/admin/returns" },
                { primary: t("refunds"), pathname: "/admin/refunds" },
                // Stores with the books have the finance pages; this is the plain version for those without.
                { primary: t("cashFlow"), pathname: "/admin/cash-flow" },
                { primary: t("coupons"), pathname: "/admin/coupons" },
                { primary: t("offers.title"), pathname: "/admin/offers" },
            ],
        },
        {
            primary: t("navCatalog"),
            icon: Package,
            children: [
                { primary: t("products"), pathname: "/admin/products" },
                { primary: t("categories"), pathname: "/admin/categories" },
                { primary: t("subCategories"), pathname: "/admin/sub-categories" },
            ],
        },
        {
            primary: t("navStock"),
            icon: Warehouse,
            children: [
                { primary: t("inventory"), pathname: "/admin/inventory", exact: true },
                { primary: t("warehouses"), pathname: "/admin/inventory/warehouses" },
                { primary: t("stockTransfers"), pathname: "/admin/inventory/transfers" },
                { primary: t("purchases"), pathname: "/admin/purchases" },
                { primary: t("suppliers"), pathname: "/admin/suppliers" },
            ],
        },
        {
            primary: t("navDelivery"),
            icon: Truck,
            children: [
                { primary: t("couriers"), pathname: "/admin/couriers" },
                { primary: t("priceList"), pathname: "/admin/price-list" },
            ],
        },
        {
            primary: t("navCustomers"),
            icon: Users,
            children: [
                { primary: t("customers"), pathname: "/admin/customers" },
                { primary: t("reviews"), pathname: "/admin/reviews" },
                { primary: t("contactMessages"), pathname: "/admin/contact" },
                { primary: t("subscribers"), pathname: "/admin/subscribers" },
            ],
        },
        {
            primary: t("navFinance"),
            icon: Wallet,
            children: [
                { primary: t("accounting.chartOfAccounts"), pathname: "/admin/chart-of-accounts" },
                { primary: t("accounting.journalEntries"), pathname: "/admin/journal" },
                { primary: t("accounting.accountStatement"), pathname: "/admin/ledger" },
                { primary: t("accounting.financialReports"), pathname: "/admin/reports" },
                { primary: t("moneyAccounts"), pathname: "/admin/money-accounts" },
                { primary: t("expenses"), pathname: "/admin/expenses" },
                { primary: t("books"), pathname: "/admin/books" },
            ],
        },
        {
            primary: t("navWebsite"),
            icon: MonitorSmartphone,
            children: [
                { primary: t("pages"), pathname: "/admin/pages" },
                { primary: t("banners"), pathname: "/admin/banners" },
                { primary: t("sections"), pathname: "/admin/sections" },
                { primary: t("productCardStyle"), pathname: "/admin/product-card" },
            ],
        },
        {
            primary: t("settings"),
            icon: Settings,
            children: [
                { primary: t("generalSettings"), pathname: "/admin/settings", exact: true },
                { primary: t("mailSettings"), pathname: "/admin/settings/mail" },
                { primary: t("paymentSettings"), pathname: "/admin/settings/payments" },
                { primary: t("activityLog"), pathname: "/admin/activity" },
            ],
        },
        {
            primary: t("navTeam"),
            icon: Users,
            children: [
                { primary: t("team.users"), pathname: "/admin/users" },
                { primary: t("team.roles"), pathname: "/admin/roles" },
            ],
        },
        {
            primary: t("helpGuide"),
            pathname: "/admin/help",
            icon: CircleHelp,
        },
    ], [t]);

    // Links the store's plan leaves out or the user's role can't open go, and so does a group left empty.
    return useMemo(() => {
        // The plain cash-in/cash-out page is for stores without the books; the finance pages replace it.
        const shown = (pathname: string) => allows(pathname) && canOpen(pathname) && !(pathname === "/admin/cash-flow" && has("finance"))
        return linksList.flatMap((link): LinkItem[] => {
            if (link.pathname && !shown(link.pathname)) return []
            if (!link.children) return [link]
            const children = link.children.filter((child) => !child.pathname || shown(child.pathname))
            return children.length ? [{ ...link, children }] : []
        })
    }, [linksList, allows, canOpen, has])
}
