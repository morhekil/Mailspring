import { sqlString } from '../../services/message-address-sql';
import { Message } from './message';
import ModelQuery from './query';

export class FolderMessageQuery extends ModelQuery<Message[]> {
  constructor(
    database: typeof import('mailspring-exports').DatabaseStore,
    private readonly accountIds: string[]
  ) {
    super(Message, database);
  }

  protected _createClone() {
    return new FolderMessageQuery(this._database, this.accountIds);
  }

  protected _orderedPageIdsSQL(order: string, limit: string) {
    const range = this.range();
    if (
      this.accountIds.length < 2 ||
      this.accountIds.length > 500 ||
      this._count ||
      !Number.isInteger(range.limit) ||
      range.limit < 0
    ) {
      return null;
    }

    const primary = this.orderSortDescriptors()[0]?.attr;
    if (primary === Message.attributes.date) {
      return `SELECT id FROM (${this._dateStreams(this._whereClause())} ${order} ${limit})`;
    }
    if (primary === Message.attributes.starred) {
      const pageEnd = Math.max(0, range.offset) + range.limit;
      if (Number.isSafeInteger(pageEnd)) {
        return this._starredPageIdsSQL(pageEnd, order, limit);
      }
    }
    return null;
  }

  private _dateStreams(where: string, columns = 'Message.id, Message.date') {
    // Each account can stream by date from MessageListDateIndex. SQLite merges these streams
    // and stops at the page boundary before evaluating the rest of the JSON placements.
    return this.accountIds
      .map(
        (id) => `SELECT ${columns} FROM Message ${where}
          AND Message.accountId = ${sqlString(id)}`
      )
      .join(' UNION ALL ');
  }

  private _starredPageIdsSQL(pageEnd: number, order: string, limit: string) {
    const columns = 'Message.id, Message.date, Message.starred';
    const ordinaryLimit = `${pageEnd} - (SELECT COUNT(*) FROM higher)`;
    const lowerLimit = `${ordinaryLimit} - (SELECT COUNT(*) FROM ordinary)`;
    // Filter nonzero flags before evaluating JSON. Zero flags stream by date for the slots
    // that positive flags leave open. Legacy negative and NULL flags sort after both.
    return `WITH higher AS MATERIALIZED (
      SELECT ${columns} FROM Message ${this._whereClause('Message.starred > 0')}
      ${order} LIMIT ${pageEnd}
    ), ordinary AS MATERIALIZED (
      ${this._dateStreams(this._whereClause('Message.starred = 0'), columns)}
      ORDER BY Message.date DESC, Message.id ASC LIMIT ${ordinaryLimit}
    ), lower AS (
      SELECT ${columns} FROM Message
      ${this._whereClause('(Message.starred < 0 OR Message.starred IS NULL)')}
      ${order} LIMIT ${lowerLimit}
    )
    SELECT id FROM (
      SELECT * FROM higher UNION ALL SELECT * FROM ordinary UNION ALL SELECT * FROM lower
    ) AS Message ${order} ${limit}`;
  }
}
