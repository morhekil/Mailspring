import { Category } from 'mailspring-exports';

export type CategoryData = {
  id?: string;
  divider?: boolean;
  newCategoryItem?: boolean;
  searchValue?: string;
  category?: Category;
  displayName?: string;
  accountName?: string;
  backgroundColor?: string;
  usage?: number;
  numThreads?: number;
  name?: string;
};
