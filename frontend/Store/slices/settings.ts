import { createSlice } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import { RootState } from '../store';
import type { StoreModule } from '@/lib/storeModules';
import type { ProductCardStyle } from '@/backend-api/settings/types';

export interface SettingsState {
    siteTitle?: Record<string, string>;
    siteDescription?: Record<string, string>;
    logo?: string;
    primaryColor?: string;
    currency?: Record<string, string>;
    phone?: string;
    whatsapp?: string;
    landLine?: string;
    email?: string;
    address?: string;
    socialMedia?: Record<string, string>[];
    showPrices?: boolean;
    productCardStyle?: ProductCardStyle;
    /** Customers may order what the main warehouse is out of while another warehouse holds it. */
    preorderEnabled?: boolean;
    /** Left unset until settings load, and when they fail to; read as every module. */
    modules?: StoreModule[];
}

const initialState: SettingsState = {};

/** The public settings response, as the storefront keeps it. */
export const toSettingsState = (settings: any): SettingsState => ({
    siteTitle: settings.siteTitle,
    siteDescription: settings.siteDescription,
    logo: settings.logo,
    primaryColor: settings.primaryColor,
    currency: settings.currency,
    phone: settings.phone,
    whatsapp: settings.whatsapp,
    landLine: settings.landLine,
    email: settings.email,
    address: settings.address,
    socialMedia: settings.socialMedia,
    showPrices: settings.showPrices,
    productCardStyle: settings.productCardStyle,
    preorderEnabled: settings.preorderEnabled,
    modules: settings.modules,
});

export const settingsSlice = createSlice({
    name: 'settings',
    initialState,
    reducers: {
        setSettings: (state, action: PayloadAction<SettingsState>) => {
            return { ...state, ...action.payload };
        },
        resetSettings: () => initialState,
    },
});

export const { setSettings, resetSettings } = settingsSlice.actions;
export const selectSettings = (state: RootState) => state.settings;

export default settingsSlice.reducer;
