import Sqlite3 from 'better-sqlite3';
import {
  AccountStore,
  MailboxPerspective,
  TaskFactory,
  FocusedPerspectiveStore,
  Thread,
  Label,
  Message,
  Folder,
  CategoryStore,
} from 'mailspring-exports';

describe('MailboxPerspective', function mailboxPerspective() {
  beforeEach(() => {
    this.accountIds = ['a1', 'a2'];
    this.accounts = {
      a1: {
        id: 'a1',
        preferredRemovalDestination: () => ({ displayName: 'archive' }),
      },
      a2: {
        id: 'a2',
        preferredRemovalDestination: () => ({ displayName: 'trash2' }),
      },
    };
    this.perspective = new MailboxPerspective(this.accountIds);
    spyOn(AccountStore, 'accountForId').andCallFake((accId) => this.accounts[accId]);
  });

  describe('isEqual', () => {
    // TODO
  });

  describe('canArchiveThreads', () => {
    it('returns false if the perspective is archive', () => {
      const accounts = [{ canArchiveThreads: () => true }, { canArchiveThreads: () => true }];
      spyOn(AccountStore, 'accountsForItems').andReturn(accounts);
      spyOn(this.perspective, 'isArchive').andReturn(true);
      expect(this.perspective.canArchiveThreads()).toBe(false);
    });

    it('returns false if one of the accounts associated with the threads cannot archive', () => {
      const accounts = [{ canArchiveThreads: () => true }, { canArchiveThreads: () => false }];
      spyOn(AccountStore, 'accountsForItems').andReturn(accounts);
      spyOn(this.perspective, 'isArchive').andReturn(false);
      expect(this.perspective.canArchiveThreads()).toBe(false);
    });

    it('returns true otherwise', () => {
      const accounts = [{ canArchiveThreads: () => true }, { canArchiveThreads: () => true }];
      spyOn(AccountStore, 'accountsForItems').andReturn(accounts);
      spyOn(this.perspective, 'isArchive').andReturn(false);
      expect(this.perspective.canArchiveThreads()).toBe(true);
    });
  });

  describe('canMoveThreadsTo', () => {
    it('returns false if the perspective is the target folder', () => {
      const accounts = [{ id: 'a' }, { id: 'b' }];
      spyOn(AccountStore, 'accountsForItems').andReturn(accounts);
      spyOn(this.perspective, 'categoriesSharedRole').andReturn('trash');
      expect(this.perspective.canMoveThreadsTo([], 'trash')).toBe(false);
    });

    it('returns false if one of the accounts associated with the threads does not have the folder', () => {
      const accounts = [{ id: 'a' }, { id: 'b' }];
      spyOn(CategoryStore, 'getCategoryByRole').andReturn(null);
      spyOn(AccountStore, 'accountsForItems').andReturn(accounts);
      spyOn(this.perspective, 'categoriesSharedRole').andReturn('inbox');
      expect(this.perspective.canMoveThreadsTo([], 'trash')).toBe(false);
    });

    it('returns true otherwise', () => {
      const accounts = [{ id: 'a' }, { id: 'b' }];
      const category = { id: 'cat' };
      spyOn(CategoryStore, 'getCategoryByRole').andReturn(category);
      spyOn(AccountStore, 'accountsForItems').andReturn(accounts);
      spyOn(this.perspective, 'categoriesSharedRole').andReturn('inbox');
      expect(this.perspective.canMoveThreadsTo([], 'trash')).toBe(true);
    });
  });

  describe('canReceiveThreadsFromAccountIds', () => {
    it('returns true if the thread account ids are included in the current account ids', () => {
      expect(this.perspective.canReceiveThreadsFromAccountIds(['a1'])).toBe(true);
    });

    it('returns false otherwise', () => {
      expect(this.perspective.canReceiveThreadsFromAccountIds(['a4'])).toBe(false);
      expect(this.perspective.canReceiveThreadsFromAccountIds([])).toBe(false);
      expect(this.perspective.canReceiveThreadsFromAccountIds()).toBe(false);
    });
  });

  describe('CategoryMailboxPerspective', () => {
    beforeEach(() => {
      this.categories = [
        new Label({ path: 'c1', accountId: 'a1' }),
        new Label({ path: 'c2', accountId: 'a2' }),
        new Label({ path: 'c3', accountId: 'a2' }),
      ];
      this.perspective = MailboxPerspective.forCategories(this.categories);
    });

    describe('canReceiveThreadsFromAccountIds', () => {
      it('returns true if the thread account ids are included in the current account ids', () => {
        expect(this.perspective.canReceiveThreadsFromAccountIds(['a1'])).toBe(true);
      });

      it('returns false otherwise', () => {
        expect(this.perspective.canReceiveThreadsFromAccountIds(['a4'])).toBe(false);
        expect(this.perspective.canReceiveThreadsFromAccountIds([])).toBe(false);
        expect(this.perspective.canReceiveThreadsFromAccountIds()).toBe(false);
      });

      it('returns false if it is a locked category', () => {
        this.perspective._categories.push(new Label({ role: 'sent', path: 'c4', accountId: 'a1' }));
        expect(this.perspective.canReceiveThreadsFromAccountIds(['a2'])).toBe(false);
      });
    });

    it('moves the selected Sent copy into Inbox on drop', () => {
      const sent = new Folder({ id: 's', accountId: 'a1', role: 'sent', path: 'Sent Items' });
      const inbox = new Folder({ id: 'i', accountId: 'a1', role: 'inbox', path: 'INBOX' });
      spyOn(FocusedPerspectiveStore, 'current').andReturn(MailboxPerspective.forCategories([sent]));
      const row = Thread.forListItem(new Message({ id: 'm', accountId: 'a1', threadId: 't' }));
      const tasks = MailboxPerspective.forCategories([inbox]).actionsForReceivingThreads(
        [row],
        'a1'
      );
      expect(Array.isArray(tasks) && tasks.length).toBe(1);
      expect(tasks[0].sourceFolderIds).toEqual(['s']);
      expect(tasks[0].messageIds).toEqual(['m']);
    });
  });

  describe('category folder ordering', () => {
    let db: Sqlite3.Database;
    const inbox = new Folder({ id: 'inbox', accountId: 'a1', role: 'inbox', path: 'INBOX' });
    const inbox2 = new Folder({ id: 'inbox2', accountId: 'a2', role: 'inbox', path: 'INBOX' });
    const sent = new Folder({ id: 'sent', accountId: 'a1', role: 'sent', path: 'Sent' });
    const custom = new Label({ id: 'custom', accountId: 'a1', path: 'Travel' });

    const ids = (perspective: MailboxPerspective, limit: number, offset = 0) => {
      const sql = perspective.threads().query().clone().idsOnly().limit(limit).offset(offset).sql();
      return db
        .prepare(sql)
        .all()
        .map((row: { id: string }) => row.id);
    };

    beforeEach(() => {
      db = new Sqlite3(':memory:');
      db.exec(`
        CREATE TABLE Thread (
          id TEXT PRIMARY KEY, accountId TEXT, starred INTEGER, inAllMail INTEGER,
          lastMessageReceivedTimestamp INTEGER, lastMessageSentTimestamp INTEGER
        );
        CREATE TABLE ThreadCategory (
          id TEXT, value TEXT, inAllMail INTEGER,
          lastMessageReceivedTimestamp INTEGER, lastMessageSentTimestamp INTEGER,
          PRIMARY KEY (id, value)
        );
        CREATE INDEX ThreadListCategoryIndex ON ThreadCategory (lastMessageReceivedTimestamp DESC, value, inAllMail, id);
        CREATE INDEX ThreadListCategorySentIndex ON ThreadCategory (lastMessageSentTimestamp DESC, value, inAllMail, id);
        CREATE INDEX ThreadUnifiedStarredIndex ON Thread (lastMessageReceivedTimestamp DESC) WHERE starred = 1 AND inAllMail = 1;
      `);
      const thread = db.prepare('INSERT INTO Thread VALUES (?, ?, ?, ?, ?, ?)');
      const category = db.prepare('INSERT INTO ThreadCategory VALUES (?, ?, ?, ?, ?)');
      const seed = (
        id: string,
        starred: number,
        received: number,
        sentAt: number,
        categories: Folder[] | Label[],
        inAllMail = 1
      ) => {
        thread.run(id, categories[0].accountId, starred, inAllMail, received, sentAt);
        for (const cat of categories) category.run(id, cat.id, inAllMail, received, sentAt);
      };
      seed('new', 0, 50, 10, [inbox, sent]);
      seed('sent-new', 0, 15, 50, [sent]);
      seed('star-old', 2, 10, 40, [inbox, sent, custom]);
      seed('star-z', 1, 20, 20, [inbox, sent]);
      seed('star-a', 1, 20, 30, [inbox, custom]);
      seed('unified', 1, 30, 60, [inbox2]);
      seed('excluded', 1, 99, 99, [inbox, sent], 0);
    });

    afterEach(() => db.close());

    it('keeps ordinary received and sent ordering by default', () => {
      expect(ids(MailboxPerspective.forCategory(inbox), 1)).toEqual(['new']);
      expect(ids(MailboxPerspective.forCategory(sent), 1)).toEqual(['sent-new']);
    });

    it('fills date-ordered pages with distinct conversations across overlapping categories', () => {
      AppEnv.config.set('core.reading.showStarredConversationsFirst', false);
      const folders = MailboxPerspective.forCategories([inbox, inbox2, custom]);
      expect(ids(folders, 3)).toEqual(['new', 'unified', 'star-a']);
      expect(ids(folders, 2, 3)).toEqual(['star-z', 'star-old']);
      expect(ids(folders, 2, 5)).toEqual([]);
    });

    it('fills sent-ordered pages with distinct conversations across overlapping sent categories', () => {
      AppEnv.config.set('core.reading.showStarredConversationsFirst', false);
      const sentLabel = new Label({ id: custom.id, accountId: custom.accountId, role: 'sent' });
      const folders = MailboxPerspective.forCategories([sent, sentLabel]);
      expect(ids(folders, 3)).toEqual(['sent-new', 'star-old', 'star-a']);
      expect(ids(folders, 2, 3)).toEqual(['star-z', 'new']);
      expect(ids(folders, 2, 5)).toEqual([]);
    });

    it('selects older starred rows before recent unstarred rows within a limited folder query', () => {
      AppEnv.config.set('core.reading.showStarredConversationsFirst', true);
      expect(ids(MailboxPerspective.forCategory(inbox), 1)).toEqual(['star-a']);
      expect(ids(MailboxPerspective.forCategory(sent), 1)).toEqual(['star-old']);
    });

    it('keeps equal dates and overlapping memberships consistent across page boundaries', () => {
      AppEnv.config.set('core.reading.showStarredConversationsFirst', true);
      const folders = MailboxPerspective.forCategories([inbox, inbox2, custom]);
      const all = ['unified', 'star-a', 'star-z', 'star-old', 'new'];
      expect(ids(folders, 10)).toEqual(all);
      expect([...ids(folders, 2), ...ids(folders, 2, 2), ...ids(folders, 2, 4)]).toEqual(all);
      expect(ids(MailboxPerspective.forCategory(custom), 10)).toEqual(['star-a', 'star-old']);
    });
  });

  describe('folder messages', () => {
    const inbox = new Folder({ id: 'inbox', accountId: 'a1', role: 'inbox', path: 'INBOX' });
    const other = new Folder({ id: 'other', accountId: 'a2', role: 'inbox', path: 'INBOX' });
    const sent = new Folder({ id: 'sent', accountId: 'a1', role: 'sent', path: 'Sent' });
    let db: Sqlite3.Database;

    beforeEach(() => {
      db = new Sqlite3(':memory:');
      db.exec(`
        CREATE TABLE Message (id TEXT PRIMARY KEY, accountId TEXT, threadId TEXT, date INTEGER,
          starred INTEGER, draft INTEGER, data TEXT);
        INSERT INTO Message VALUES
          ('old', 'a1', 'one', 1, 1, 0, '{"folders":{"inbox":2}}'),
          ('reply', 'a1', 'one', 5, 0, 0, '{"folders":{"inbox":0,"sent":0}}'),
          ('outgoing', 'a1', 'one', 6, 0, 0, '{"folders":{"sent":0}}'),
          ('draft', 'a1', 'one', 7, 0, 1, '{"folders":{"inbox":4}}'),
          ('other', 'a2', 'two', 5, 0, 0, '{"folders":{"other":0}}'),
          ('middle', 'a1', 'three', 3, 0, 0, '{"folders":{"inbox":1}}');
      `);
    });
    afterEach(() => db.close());

    const ids = (folders: (Folder | Label)[], offset = 0, limit = 10) => {
      const query = MailboxPerspective.forCategories(folders).folderMessagesQuery();
      const sql = query.idsOnly().limit(limit).offset(offset).sql();
      return db
        .prepare(sql)
        .all()
        .map((row: { id: string }) => row.id);
    };

    it('orders individual messages before paging and includes each matching message once', () => {
      expect(ids([inbox])).toEqual(['reply', 'middle', 'old']);
      expect(ids([sent])).toEqual(['outgoing', 'reply']);
      expect(ids([inbox, sent])).toEqual(['outgoing', 'reply', 'middle', 'old']);
      expect(ids([inbox, other], 0, 1)).toEqual(['other']);
      expect(ids([inbox, other], 1, 2)).toEqual(['reply', 'middle']);
      AppEnv.config.set('core.reading.showStarredConversationsFirst', true);
      expect(ids([inbox], 0, 1)).toEqual(['old']);
    });

    it('bounds placement checks for an All Inboxes page as a message moves out and back', () => {
      db.exec(`
        CREATE INDEX MessageListDateIndex ON Message (accountId, date DESC);
        WITH RECURSIVE older(n) AS (
          VALUES(1) UNION ALL SELECT n + 1 FROM older WHERE n < 2000
        )
        INSERT INTO Message
          SELECT 'older-' || n, 'a1', 'one', -n, 0, 0, '{"folders":{"inbox":0}}' FROM older;
      `);
      let visibilityChecks = 0;
      db.function('json_array_length', (_data, _path) => {
        visibilityChecks += 1;
        return null;
      });

      expect(ids([inbox, other], 1, 2)).toEqual(['reply', 'middle']);
      db.exec(`UPDATE Message SET data = '{"folders":{"trash":0}}' WHERE id = 'reply'`);
      expect(ids([inbox, other], 1, 2)).toEqual(['middle', 'old']);
      db.exec(`UPDATE Message SET data = '{"folders":{"inbox":0}}' WHERE id = 'reply'`);
      expect(ids([inbox, other], 1, 2)).toEqual(['reply', 'middle']);
      expect(visibilityChecks).toBeLessThan(60);
    });

    it('pages starred, ordinary, and legacy null flags in order without checking every placement', () => {
      AppEnv.config.set('core.reading.showStarredConversationsFirst', true);
      db.exec(`
        CREATE INDEX MessageListDateIndex ON Message (accountId, date DESC);
        WITH RECURSIVE older(n) AS (
          VALUES(1) UNION ALL SELECT n + 1 FROM older WHERE n < 2000
        )
        INSERT INTO Message
          SELECT 'older-' || n, 'a1', 'one', -n, 0, 0, '{"folders":{"inbox":0}}' FROM older;
        INSERT INTO Message VALUES
          ('ties', 'a2', 'two', 1, 1, 0, '{"folders":{"other":2}}'),
          ('first', 'a2', 'two', 1, 2, 0, '{"folders":{"other":2}}'),
          ('null', 'a2', 'two', 20, NULL, 0, '{"folders":{"other":0}}'),
          ('negative', 'a1', 'one', 20, -1, 0, '{"folders":{"inbox":0}}'),
          ('outside', 'a3', 'three', 20, 3, 0, '{"folders":{"inbox":2}}');
      `);
      let visibilityChecks = 0;
      db.function('json_array_length', (_data, _path) => {
        visibilityChecks += 1;
        return null;
      });

      expect(ids([inbox, other], 0, 4)).toEqual(['first', 'old', 'ties', 'other']);
      db.exec(`UPDATE Message SET data = '{"folders":{"trash":0}}' WHERE id = 'old'`);
      expect(ids([inbox, other], 1, 3)).toEqual(['ties', 'other', 'reply']);
      db.exec(`UPDATE Message SET data = '{"folders":{"inbox":2}}' WHERE id = 'old'`);
      expect(ids([inbox, other], 1, 3)).toEqual(['old', 'ties', 'other']);
      db.exec('UPDATE Message SET starred = 0 WHERE starred > 0');
      expect(ids([inbox, other], 1, 3)).toEqual(['reply', 'middle', 'first']);
      expect(visibilityChecks).toBeLessThan(100);

      expect(ids([inbox, other], 2006, 2)).toEqual(['negative', 'null']);
    });

    it('matches live placement changes including zero flags and keeps virtual views separate', () => {
      const matchers = MailboxPerspective.forCategory(inbox).folderMessagesQuery().matchers();
      const message = new Message({
        id: 'm',
        accountId: 'a1',
        folders: { inbox: 0 },
        draft: false,
      });
      expect(message.matches(matchers)).toBe(true);
      message.folders = { sent: 0 };
      expect(message.matches(matchers)).toBe(false);
      expect(MailboxPerspective.forUnread([inbox]).folderMessagesQuery()).toBeNull();
      expect(MailboxPerspective.forStarred(['a1']).folderMessagesQuery()).toBeNull();
    });

    it('resolves Gmail labels on the message in All Mail, scoped to its account', () => {
      const gmail = new Label({ id: 'gmail', accountId: 'a1', role: 'inbox', path: 'INBOX' });
      const travel = new Label({ id: 'travel', accountId: 'a1', path: "Kay's trips" });
      spyOn(CategoryStore, 'getAllMailCategory').andReturn(new Folder({ id: 'all' }));
      const data = { folders: { all: 0 }, labels: ['\\Inbox', travel.path] };
      db.prepare("UPDATE Message SET data = ? WHERE id IN ('reply', 'other')").run(
        JSON.stringify(data)
      );
      db.prepare("UPDATE Message SET data = ? WHERE id = 'old'").run(
        JSON.stringify({ ...data, folders: { trash: 0 } })
      );
      expect(ids([gmail, other])).toEqual(['reply']);
      expect(ids([travel])).toEqual(['reply']);
      const message = new Message({ ...data, accountId: 'a1', id: 'reply', draft: false });
      expect(
        message.matches(MailboxPerspective.forCategory(gmail).folderMessagesQuery().matchers())
      ).toBe(true);
    });
  });

  describe('sourceFolderIdsForAccount', () => {
    it('returns the folder the perspective shows for each account of a unified view', () => {
      const perspective = MailboxPerspective.forCategories([
        new Folder({ id: 'inbox-1', accountId: 'a1', role: 'inbox', path: 'INBOX' } as any),
        new Folder({ id: 'inbox-2', accountId: 'a2', role: 'inbox', path: 'INBOX' } as any),
      ]);
      expect(perspective.sourceFolderIdsForAccount('a1')).toEqual(['inbox-1']);
      expect(perspective.sourceFolderIdsForAccount('a2')).toEqual(['inbox-2']);
      expect(perspective.sourceFolderIdsForAccount('a3')).toEqual([]);
    });

    it('returns nothing for a label, which holds no copy of its own', () => {
      const perspective = MailboxPerspective.forCategories([
        new Label({ id: 'label-1', accountId: 'a1', path: 'Receipts' } as any),
      ]);
      expect(perspective.sourceFolderIdsForAccount('a1')).toEqual([]);
    });

    it('returns nothing for a perspective without categories', () => {
      expect(MailboxPerspective.forStarred(['a1']).sourceFolderIdsForAccount('a1')).toEqual([]);
    });
  });
});
