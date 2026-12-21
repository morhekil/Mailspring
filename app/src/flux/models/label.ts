import { Category } from './category';

// Mailsync stores Gmail system labels by their X-GM-LABELS names, even for localized folders.
const systemLabels = {
  inbox: '\\Inbox',
  sent: '\\Sent',
  important: '\\Important',
  drafts: '\\Draft',
  starred: '\\Starred',
};

export class Label extends Category {
  static namesFor(category: Category): string[] {
    return [category.path, systemLabels[category.role]].filter(Boolean);
  }

  displayType() {
    return 'label';
  }
}
