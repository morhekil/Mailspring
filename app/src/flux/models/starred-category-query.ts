import { Matcher, SortOrder } from '../attributes';
import ModelQuery from './query';
import { Thread } from './thread';

// Mailsync stores the number of starred messages in a thread.
const STARRED = 'COALESCE(`Thread`.`starred` > 0, 0)';

export class StarredThreadOrder extends SortOrder {
  constructor() {
    super(Thread.attributes.starred);
  }

  orderBySQL() {
    return `${STARRED} DESC`;
  }
}

export class StarredCategoryQuery extends ModelQuery<Thread[]> {
  protected _createClone() {
    return new StarredCategoryQuery(this._klass, this._database);
  }

  _canSubselectForJoin() {
    return !this._count && Number.isInteger(this.range().limit);
  }

  _subselectSQL(categories: Matcher, matchers: Matcher[], _order: string, limit: string) {
    const date = this.orderSortDescriptors()[1].attr.tableColumn;
    const dateIndex =
      date === 'lastMessageSentTimestamp'
        ? 'ThreadListCategorySentIndex'
        : 'ThreadListCategoryIndex';
    const { offset, limit: count } = this.range();
    const categorySQL = categories.whereSQL(Thread);
    const categoryRef = `\`${categories.joinTableRef()}\``;
    const filters = matchers
      .map((matcher) => {
        const source = matcher === categories ? categoryRef : '`Thread`';
        return matcher.whereSQL(Thread).replace(source, '`category`');
      })
      .join(' AND ');
    const unique = this._distinct
      ? `AND NOT EXISTS (
          SELECT 1 FROM ThreadCategory AS other
          WHERE other.id = category.id AND other.value < category.value
          AND ${categorySQL.replace(categoryRef, '`other`')}
        )`
      : '';

    // Read each group in the category's indexed date order and sort only the page candidates.
    const group = (starred: number) => `
      SELECT category.id, category.${date} AS date
      FROM ThreadCategory AS category INDEXED BY ${dateIndex}
      CROSS JOIN Thread ON Thread.id = category.id
      WHERE ${filters} AND ${STARRED} = ${starred} ${unique}
      ORDER BY category.${date} DESC, category.id ASC
      LIMIT ${offset + count}
    `;
    return `WITH starred AS (${group(1)}), unstarred AS (${group(0)})
      SELECT id FROM (
        SELECT id, date, 1 AS priority FROM starred
        UNION ALL SELECT id, date, 0 AS priority FROM unstarred
      ) ORDER BY priority DESC, date DESC, id ASC ${limit}`;
  }
}
