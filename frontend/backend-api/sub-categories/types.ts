import { LocalizedField } from "../globalTypes";
import { Category } from "../categories/types";

export type SubCategory = {
  _id: string;
  name: LocalizedField;
  description?: LocalizedField;
  image?: string;
  slug: string;
  categories: Category[];
  isActive: boolean;
  order: number;
};
