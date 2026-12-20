import Sqlite3 from 'better-sqlite3';
import {
  AccountStore,
  MailboxPerspective,
  TaskFactory,
  Label,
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

    describe('receiveThreads', () => {
      // TODO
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
