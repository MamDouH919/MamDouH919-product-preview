import type { LocalizedField } from '../schemas/localized-field.schema';

/** What the platform dashboard sets of the store's texts. Its name and description are the store's own settings. */
export interface StoreInfo {
  /** How the currency is written to shoppers ("جنية" / "EGP"). Display only. */
  currency?: LocalizedField;
}
