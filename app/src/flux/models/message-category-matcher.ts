import { Matcher } from '../attributes/matcher';
import CategoryStore from '../stores/category-store';
import { sqlString } from '../../services/message-address-sql';
import { Category } from './category';
import { Folder } from './folder';
import { Message } from './message';

// Mailsync stores Gmail system labels by their X-GM-LABELS names, even for localized folders.
const systemLabels = {
  inbox: '\\Inbox',
  sent: '\\Sent',
  important: '\\Important',
  drafts: '\\Draft',
  starred: '\\Starred',
};

export class MessageCategoryMatcher extends Matcher {
  private placements: { accountId: string; folderId: string; labels?: string[] }[];

  constructor(categories: Category[]) {
    super(Message.attributes.folders);
    this.placements = categories.map((category) => {
      const { accountId, id, role, path } = category;
      if (category instanceof Folder) return { accountId, folderId: id };
      return {
        accountId,
        folderId: CategoryStore.getAllMailCategory(accountId)?.id,
        labels: [path, systemLabels[role]].filter(Boolean),
      };
    });
  }

  evaluate(message: Message) {
    return (
      !message.isHidden() &&
      this.placements.some(
        ({ accountId, folderId, labels }) =>
          message.accountId === accountId &&
          message.folderIds().includes(folderId) &&
          (!labels || labels.some((label) => message.labels?.includes(label)))
      )
    );
  }

  whereSQL() {
    // The JSON map includes pending moves. A zero value is a read, unstarred copy.
    const conditions = this.placements.map(({ accountId, folderId, labels }) => {
      if (!folderId) return '0';
      const folder = `Message.accountId = ${sqlString(accountId)} AND EXISTS (
        SELECT 1 FROM json_each(Message.data, '$.folders') WHERE key = ${sqlString(folderId)})`;
      if (!labels) return folder;
      return `${folder} AND EXISTS (SELECT 1 FROM json_each(Message.data, '$.labels')
        WHERE value IN (${labels.map(sqlString).join(', ')}))`;
    });
    // Match Message.isHidden() before applying the page limit.
    return `(${conditions.join(' OR ')}) AND Message.id NOT GLOB 'deleted-*'
      AND NOT COALESCE((
        json_array_length(Message.data, '$.from') = 1 AND json_array_length(Message.data, '$.to') = 1
        AND json_extract(Message.data, '$.from[0].email') = json_extract(Message.data, '$.to[0].email')
        AND json_extract(Message.data, '$.from[0].name') GLOB '*via Mailspring'
      ), 0)`;
  }
}
