import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import path from 'path';
import Database from 'better-sqlite3';

export function syntheticAccounts(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `mail${index + 1}`,
    __cls: 'Account',
    provider: 'imap',
    name: `Test Account ${index + 1}`,
    emailAddress: `account${index + 1}@example.test`,
    // The fixture never contacts a real mail server.
    settings: {
      imap_host: '127.0.0.1',
      imap_port: 1,
      imap_username: `account${index + 1}@example.test`,
      imap_security: 'none',
      smtp_host: '127.0.0.1',
      smtp_port: 1,
      smtp_username: `account${index + 1}@example.test`,
      smtp_security: 'none',
    },
  }));
}

const folders = [
  ['inbox', 'INBOX', 'inbox'],
  ['sent', 'Sent', 'sent'],
  ['archive', 'Archive', 'archive'],
  ['drafts', 'Drafts', 'drafts'],
  ['trash', 'Trash', 'trash'],
  ['spam', 'Spam', 'spam'],
  ['archived', 'Archived', ''],
  ['travel', 'Travel', ''],
  ['spain', 'Travel/Spain', ''],
];

export function seedSyntheticMailbox(
  appRoot: string,
  configDir: string,
  accounts: ReturnType<typeof syntheticAccounts>,
  threadCount: number
) {
  execFileSync(
    path.join(appRoot, process.platform === 'win32' ? 'mailsync.exe' : 'mailsync'),
    ['--mode', 'migrate'],
    {
      env: { ...process.env, CONFIG_DIR_PATH: configDir, IDENTITY_SERVER: 'unknown' },
    }
  );

  const db = new Database(path.join(configDir, 'edgehill.db'), { fileMustExist: true });
  try {
    seed(db, accounts, threadCount);
  } finally {
    db.close();
  }
}

function seed(
  db: Database.Database,
  accounts: ReturnType<typeof syntheticAccounts>,
  threadCount: number
) {
  const insertAccount = db.prepare(
    'INSERT INTO Account (id, data, email_address) VALUES (?, ?, ?)'
  );
  const insertFolder = db.prepare(
    'INSERT INTO Folder (id, accountId, version, data, path, role) VALUES (?, ?, 1, ?, ?, ?)'
  );
  const insertThread = db.prepare(`
    INSERT INTO Thread (id, accountId, version, data, subject, snippet, unread, starred,
      firstMessageTimestamp, lastMessageTimestamp, lastMessageReceivedTimestamp,
      lastMessageSentTimestamp, inAllMail, isSearchIndexed)
    VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  const insertCategory = db.prepare('INSERT INTO ThreadCategory VALUES (?, ?, ?, ?, ?, ?)');
  const insertMessage = db.prepare(`
    INSERT INTO Message
      (id, accountId, version, data, headerMessageId, subject, date, unread, starred, draft, threadId)
    VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 0, ?)
  `);
  const insertPlacement = db.prepare(`
    INSERT INTO MessageFolder (accountId, messageId, folderId, remoteUID, unread, starred)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const insertBody = db.prepare('INSERT INTO MessageBody VALUES (?, ?, ?)');
  const insertSearch = db.prepare('INSERT INTO ThreadSearch VALUES (?, ?, ?, ?, ?, ?)');

  db.transaction(() => {
    const foldersByAccount = accounts.map((account) => {
      insertAccount.run(account.id, JSON.stringify(account), account.emailAddress);
      return new Map(
        folders.map(([key, folderPath, role]) => {
          const folder = {
            __cls: 'Folder',
            id: `${account.id}-${key}`,
            aid: account.id,
            v: 1,
            path: folderPath,
            role,
            localStatus: { syncedMinUID: 1, busy: false },
          };
          insertFolder.run(folder.id, account.id, JSON.stringify(folder), folderPath, role);
          return [key, folder];
        })
      );
    });

    for (let index = 0; index < threadCount; index++) {
      const accountIndex = Math.floor(index / 3) % accounts.length;
      const account = accounts[accountIndex];
      const accountFolders = foldersByAccount[accountIndex];
      const id = `thread-${String(index).padStart(6, '0')}`;
      const messageId = `message-${String(index).padStart(6, '0')}`;
      const placement = index % 10;
      const keys = [];
      if (placement < 7) keys.push('inbox');
      if (placement >= 5) keys.push('sent');
      if (index % 7 < 3) keys.push('travel');
      if (index % 13 < 3) keys.push('spain');
      if (index % 11 === 0) keys.push('archived');
      if (index % 11 === 1) keys.push('archive');
      const inAllMail = index % 73 !== 0;
      const memberships = (inAllMail ? keys : ['trash']).map((key) => {
        const folder = accountFolders.get(key);
        assert(folder, `Missing synthetic folder: ${key}`);
        return folder;
      });
      const starred = index % 19 === 2;
      const unread = index % 4 === 1;
      // Equal received timestamps and differing sent order exercise window boundaries.
      const received = 1_700_000_000 + Math.floor(index / 3) * 180;
      const sent = placement >= 5 ? received - (index % 37) * 360 : null;
      const from = { email: 'sender@example.test', name: 'Test Sender' };
      const to = { email: account.emailAddress, name: account.name };
      const cc = { email: 'copy@example.test', name: 'Test Copy' };
      const subject = `Test conversation ${id}${index % 11 === 3 ? ' SMTP' : ''}`;
      const snippet = 'The synthetic message is ready for the test mailbox.';
      const body = `<p>${snippet}</p><p>The reply can reference the original message.</p>`;
      insertThread.run(
        id,
        account.id,
        JSON.stringify({
          __cls: 'Thread',
          id,
          aid: account.id,
          v: 1,
          subject,
          snippet,
          unread,
          starred,
          fmt: received,
          lmrt: received,
          lmst: sent,
          inAllMail,
          folders: memberships,
          labels: [],
          participants: [from, to, cc],
        }),
        subject,
        snippet,
        Number(unread),
        Number(starred),
        received,
        received,
        received,
        sent,
        Number(inAllMail)
      );
      const hMsgId = `${messageId}@example.test`;
      const placements = Object.fromEntries(
        memberships.map((folder) => [folder.id, Number(unread) + Number(starred) * 2])
      );
      insertMessage.run(
        messageId,
        account.id,
        JSON.stringify({
          __cls: 'Message',
          id: messageId,
          aid: account.id,
          v: 1,
          threadId: id,
          hMsgId,
          subject,
          snippet,
          date: received,
          unread,
          starred,
          draft: false,
          from: [from],
          to: [to],
          cc: [cc],
          files: [],
          folders: placements,
        }),
        hMsgId,
        subject,
        received,
        Number(unread),
        Number(starred),
        id
      );
      insertBody.run(messageId, body, received);
      insertSearch.run(id, subject, to.email, from.email, keys.join(' '), snippet);
      for (const folder of memberships) {
        insertCategory.run(id, folder.id, Number(inAllMail), Number(unread), received, sent);
        insertPlacement.run(
          account.id,
          messageId,
          folder.id,
          index + 1,
          Number(unread),
          Number(starred)
        );
      }
    }

    db.exec(`
      INSERT INTO ThreadCounts (categoryId, unread, total)
      SELECT value, SUM(unread), COUNT(*) FROM ThreadCategory GROUP BY value
    `);
  })();
}
