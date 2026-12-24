/*
 * decaffeinate suggestions:
 * DS102: Remove unnecessary code created because of implicit returns
 * Full docs: https://github.com/decaffeinate/decaffeinate/blob/master/docs/suggestions.md
 */
import { Message } from '../../src/flux/models/message';
import * as Actions from '../../src/flux/actions';
import DatabaseStore from '../../src/flux/stores/database-store';
import { DraftEditingSession } from '../../src/flux/stores/draft-editing-session';
const { DraftChangeSet } = DraftEditingSession;
import _ from 'underscore';
import fs from 'fs';
import os from 'os';
import path from 'path';
import TaskQueue from '../../src/flux/stores/task-queue';
import DraftStore from '../../src/flux/stores/draft-store';
import { AccountStore } from '../../src/flux/stores/account-store';
import { Contact } from '../../src/flux/models/contact';
import { DestroyDraftTask } from '../../src/flux/tasks/destroy-draft-task';
import { SendDraftTask } from '../../src/flux/tasks/send-draft-task';
import { SyncbackDraftTask } from '../../src/flux/tasks/syncback-draft-task';
import { parse } from '../../../markdown-editor/parser.ts';
import * as markdownBody from '../../src/components/composer-editor/markdown-body';
import {
  replaceMarkdownBody,
  splitMarkdownBody,
} from '../../src/components/composer-editor/markdown-body';

xdescribe('DraftEditingSession Specs', function () {
  describe('DraftChangeSet', function () {
    beforeEach(function () {
      this.onAddChanges = jasmine.createSpy('onAddChanges');
      this.commitResolve = null;
      this.commitResolves = [];
      this.onCommit = jasmine.createSpy('commit').andCallFake(() => {
        new Promise((resolve, reject) => {
          this.commitResolves.push(resolve);
          this.commitResolve = resolve;
        });
      });

      this.changeSet = new DraftChangeSet({
        onAddChanges: this.onAddChanges,
        onCommit: this.onCommit,
      });
      this.changeSet._pending = { subject: 'Change to subject line' };
    });

    describe('teardown', () =>
      it('should remove all of the pending and saving changes', function () {
        this.changeSet.teardown();
        expect(this.changeSet._saving).toEqual({});
        expect(this.changeSet._pending).toEqual({});
      }));

    describe('add', function () {
      it('should mark that the draft is not pristine', function () {
        this.changeSet.add({ body: 'Hello World!' });
        expect(this.changeSet._pending.pristine).toEqual(false);
      });

      it('should add the changes to the _pending set', function () {
        this.changeSet.add({ body: 'Hello World!' });
        expect(this.changeSet._pending.body).toEqual('Hello World!');
      });

      describe('otherwise', () =>
        it('should commit after thirty seconds', function () {
          spyOn(this.changeSet, 'commit');
          this.changeSet.add({ body: 'Hello World!' });
          expect(this.changeSet.commit).not.toHaveBeenCalled();
          advanceClock(31000);
          expect(this.changeSet.commit).toHaveBeenCalled();
        }));
    });

    describe('commit', function () {
      it('should resolve immediately if the pending set is empty', function () {
        this.changeSet._pending = {};
        waitsForPromise(() => {
          return this.changeSet.commit().then(() => {
            expect(this.onCommit).not.toHaveBeenCalled();
          });
        });
      });

      it('should move changes to the saving set', function () {
        const pendingBefore = { ...this.changeSet._pending };
        expect(this.changeSet._saving).toEqual({});
        this.changeSet.commit();
        advanceClock();
        expect(this.changeSet._pending).toEqual({});
        expect(this.changeSet._saving).toEqual(pendingBefore);
      });

      it('should call the commit handler and then clear the saving set', function () {
        this.changeSet.commit();
        advanceClock();
        expect(this.changeSet._saving).not.toEqual({});
        this.commitResolve();
        advanceClock();
        expect(this.changeSet._saving).toEqual({});
      });

      describe('concurrency', () =>
        it('the commit function should always run serially', function () {
          let firstFulfilled = false;
          let secondFulfilled = false;

          this.changeSet._pending = { subject: 'A' };
          this.changeSet.commit().then(() => {
            this.changeSet._pending = { subject: 'B' };
            firstFulfilled = true;
          });
          this.changeSet.commit().then(() => {
            secondFulfilled = true;
          });

          advanceClock();
          expect(firstFulfilled).toBe(false);
          expect(secondFulfilled).toBe(false);
          this.commitResolves[0]();
          advanceClock();
          expect(firstFulfilled).toBe(true);
          expect(secondFulfilled).toBe(false);
          this.commitResolves[1]();
          advanceClock();
          expect(firstFulfilled).toBe(true);
          expect(secondFulfilled).toBe(true);
        }));
    });
  });

  describe('DraftEditingSession', function () {
    describe('constructor', function () {
      it('should make a query to fetch the draft', function () {
        spyOn(DatabaseStore, 'run').andCallFake(() => {
          return new Promise((resolve, reject) => {});
        });
        const session = new DraftEditingSession('client-id');
        expect(DatabaseStore.run).toHaveBeenCalled();
      });

      describe('when given a draft object', function () {
        beforeEach(function () {
          spyOn(DatabaseStore, 'run');
          this.draft = new Message({ draft: true, body: '123' });
          this.session = new DraftEditingSession('client-id', this.draft);
        });

        it('should not make a query for the draft', () =>
          expect(DatabaseStore.run).not.toHaveBeenCalled());

        it('prepare should resolve without querying for the draft', function () {
          waitsForPromise(() =>
            this.session.prepare().then(() => {
              expect(this.session.draft()).toBeDefined();
              expect(DatabaseStore.run).not.toHaveBeenCalled();
            })
          );
        });
      });
    });

    describe('prepare', function () {
      beforeEach(function () {
        this.draft = new Message({ draft: true, body: '123', id: 'client-id' });
        spyOn(DraftEditingSession.prototype, 'prepare');
        this.session = new DraftEditingSession('client-id');
        spyOn(this.session, '_setDraft').andCallThrough();
        spyOn(DatabaseStore, 'run').andCallFake((modelQuery) => {
          return Promise.resolve(this.draft);
        });
        jasmine.unspy(DraftEditingSession.prototype, 'prepare');
      });

      it('should call setDraft with the retrieved draft', function () {
        waitsForPromise(() => {
          return this.session.prepare().then(() => {
            expect(this.session._setDraft).toHaveBeenCalledWith(this.draft);
          });
        });
      });

      it('should resolve with the DraftEditingSession', function () {
        waitsForPromise(() => {
          return this.session.prepare().then((val) => {
            expect(val).toBe(this.session);
          });
        });
      });

      describe('error handling', function () {
        it('should reject if the draft session has already been destroyed', function () {
          waitsForPromise(() => {
            return this.session
              .prepare()
              .then(() => {
                expect(false).toBe(true);
              })
              .catch((val) => {
                expect(val instanceof Error).toBe(true);
              });
          });
        });

        it('should reject if the draft cannot be found', function () {
          this.draft = null;
          waitsForPromise(() => {
            return this.session
              .prepare()
              .then(() => {
                expect(false).toBe(true);
              })
              .catch((val) => {
                expect(val instanceof Error).toBe(true);
              });
          });
        });
      });
    });

    describe('when a draft changes', function () {
      beforeEach(function () {
        this.draft = new Message({ draft: true, id: 'client-id', body: 'A', subject: 'initial' });
        this.session = new DraftEditingSession('client-id', this.draft);
        advanceClock();

        spyOn(Actions, 'queueTask').andReturn(Promise.resolve());
      });

      it('should ignore the update unless it applies to the current draft', function () {
        spyOn(this.session, 'trigger');
        this.session._onDraftChanged({ objectClass: 'message', objects: [new Message({} as any)] });
        expect(this.session.trigger).not.toHaveBeenCalled();
        this.session._onDraftChanged({ objectClass: 'message', objects: [this.draft] });
        expect(this.session.trigger).toHaveBeenCalled();
      });

      it('should apply the update to the current draft', function () {
        const updatedDraft = this.draft.clone();
        updatedDraft.subject = 'This is the new subject';
        spyOn(this.session, '_setDraft');

        this.session._onDraftChanged({ objectClass: 'message', objects: [updatedDraft] });
        expect(this.session._setDraft).toHaveBeenCalled();
        const draft = this.session._setDraft.calls[0].args[0];
        expect(draft.subject).toEqual(updatedDraft.subject);
      });

      it('atomically commits changes', function () {
        spyOn(DatabaseStore, 'run').andReturn(Promise.resolve(this.draft));
        spyOn(DatabaseStore, 'inTransaction').andCallThrough();
        this.session.changes.add({ body: '123' });
        waitsForPromise(() => {
          return this.session.changes.commit().then(() => {
            expect(DatabaseStore.inTransaction).toHaveBeenCalled();
            expect((DatabaseStore.inTransaction as jasmine.Spy).calls.length).toBe(1);
          });
        });
      });

      it('persist the applied changes', function () {
        spyOn(DatabaseStore, 'run').andReturn(Promise.resolve(this.draft));
        this.session.changes.add({ body: '123' });
        waitsForPromise(() => {
          return this.session.changes.commit().then(() => {
            expect((this as any).updated.body).toBe('123');
          });
        });
      });

      describe('when findBy does not return a draft', () =>
        it("continues and persists it's local draft reference, so it is resaved and draft editing can continue", function () {
          spyOn(DatabaseStore, 'run').andReturn(Promise.resolve(null));
          this.session.changes.add({ body: '123' });
          waitsForPromise(() => {
            return this.session.changes.commit().then(() => {
              expect((this as any).updated.body).toBe('123');
            });
          });
        }));

      it('does nothing if the draft is marked as destroyed', function () {
        spyOn(DatabaseStore, 'run').andReturn(Promise.resolve(this.draft));
        spyOn(DatabaseStore, 'inTransaction').andCallThrough();
        return waitsForPromise(() => {
          this.session.changes.add({ body: '123' });
          return this.session.changes.commit().then(() => {
            expect(DatabaseStore.inTransaction).not.toHaveBeenCalled();
          });
        });
      });
    });
  });
});

describe('DraftEditingSession sending account', () => {
  it('keeps the exact reply or forward source when the draft changes accounts', async () => {
    const [original, sender] = AccountStore.accounts();
    spyOn(AccountStore, 'accountForEmail').andReturn(sender);
    let copy: Message;
    spyOn(Actions, 'queueTask').andCallFake((task: SyncbackDraftTask) => {
      if (task instanceof SyncbackDraftTask) copy = task.draft;
    });
    spyOn(TaskQueue, 'waitForPerformLocal').andCallFake(async (task) => task);
    spyOn(DatabaseStore, 'findBy').andCallFake(async () => copy);
    const originalMessage = {
      originalMessageId: 'a-message-in-the-original-account',
      originalMessageAccountId: original.id,
    };
    for (const header of ['replyToHeaderMessageId', 'forwardedHeaderMessageId']) {
      const draft = new Message({
        accountId: original.id,
        headerMessageId: 'draft@example.test',
        from: [sender.defaultMe()],
        draft: true,
        body: '',
        ...originalMessage,
        [header]: 'original@example.test',
      });
      const session = new DraftEditingSession(draft.headerMessageId, draft);
      try {
        await session.ensureCorrectAccount();
        expect(copy.accountId).toBe(sender.id);
        expect(copy.toJSON().originalMessageId).toBe(originalMessage.originalMessageId);
        expect(copy.toJSON().originalMessageAccountId).toBe(original.id);
        expect(copy[header]).toBe('original@example.test');
      } finally {
        session.teardown();
      }
    }
  });
});

describe('DraftEditingSession.applyMountedEditorValue', () => {
  const { convertFromHTML } = require('../../src/components/composer-editor/conversion');
  let session: DraftEditingSession;

  beforeEach(() => {
    const draft = new Message({ headerMessageId: 'h-1', draft: true, body: '<div>Hi</div>' });
    session = new DraftEditingSession('h-1', draft);
    spyOn(session.changes, 'add').andCallThrough();
  });

  afterEach(() => session.teardown());

  // Slate reports an edit to onChange a microtask after applying it to the editor's value.
  it("takes the editor's value when the draft has not caught up with it", () => {
    session.setMountedEditor({
      value: convertFromHTML('<div>Hi<img src="cid:abc" width="10" height="10"></div>'),
    } as any);
    session.applyMountedEditorValue();
    expect(session.draft().body).toContain('cid:abc');
    expect(session.changes.dirtyFields()).toContain('body');
  });

  it('leaves the draft alone when it already has the editor value', () => {
    session.setMountedEditor({ value: session.draft().bodyEditorState } as any);
    session.applyMountedEditorValue();
    expect(session.changes.add).not.toHaveBeenCalled();
  });

  it('does nothing without a mounted editor', () => {
    session.applyMountedEditorValue();
    expect(session.changes.add).not.toHaveBeenCalled();
  });
});

describe('Markdown draft recovery', () => {
  const headerMessageId = 'draft@example.test';
  const source = '    indent\n\n**Résumé 🌠**  \n';
  const body =
    '<pre>indent</pre><strong>Résumé 🌠</strong><signature><b>Team</b></signature><blockquote>Quote</blockquote>';
  let profile: string;
  let session: DraftEditingSession;
  let saved: Message;
  let queued: jasmine.Spy;

  beforeEach(() => {
    profile = fs.mkdtempSync(path.join(os.tmpdir(), 'markdown-draft-'));
    spyOn(AppEnv, 'getConfigDirPath').andReturn(profile);
    queued = spyOn(Actions, 'queueTask').andCallFake((task: SyncbackDraftTask) => {
      if (task instanceof SyncbackDraftTask) saved = task.draft.clone();
    });
    spyOn(TaskQueue, 'waitForPerformLocal').andCallFake((task) => Promise.resolve(task));
    session = new DraftEditingSession(
      headerMessageId,
      new Message({ headerMessageId, draft: true, body: '' })
    );
  });

  afterEach(() => {
    session.teardown();
    fs.rmSync(profile, { recursive: true, force: true });
  });

  it('reopens exact source after autosave and submits only rendered HTML to Mailsync', async () => {
    session.setMarkdownSource(source, body);
    advanceClock(10000);
    expect(queued.callCount).toBe(1);
    await session.changes.commit();
    expect(saved.body).toBe(body);
    expect(JSON.stringify(saved.toJSON())).not.toContain('**Résumé');
    session.teardown();
    spyOn(DatabaseStore, 'findBy').andReturn({ include: () => Promise.resolve(saved) } as any);
    session = new DraftEditingSession(headerMessageId);
    await session.prepare();
    expect(session.markdownSource).toBe(source);
    expect(session.draft().body).toBe(body);
    expect(session.changes.isDirty()).toBe(false);
  });

  function reopen(draft = saved) {
    session.teardown();
    session = new DraftEditingSession(headerMessageId, draft.clone());
    return session.markdownSource;
  }

  it('invalidates old source when an equivalent edit fails to save and retries on commit', async () => {
    session.setMarkdownSource(source, body);
    await session.changes.commit();
    const replacement = source.replace('**Résumé 🌠**', '__Résumé 🌠__');
    const write = spyOn(fs, 'writeFileSync').andCallFake(() => {
      throw new Error('out of space');
    });
    session.setMarkdownSource(replacement, body);
    await session.changes.commit();
    write.andCallThrough();
    expect(saved.body).toBe(body);
    expect(queued.callCount).toBe(2);
    const reopened = new DraftEditingSession(headerMessageId, saved.clone());
    expect(reopened.markdownSource).toBe(null);
    expect(reopened.draft().body).toBe(body);
    reopened.teardown();
    expect(session.changes.isDirty()).toBe(true);
    await session.changes.commit();
    expect(session.changes.isDirty()).toBe(false);
    expect(reopen()).toBe(replacement);
  });

  it('removes the temporary source when atomic replacement fails', async () => {
    const rename = spyOn(fs, 'renameSync').andCallFake(() => {
      throw new Error('rename failed');
    });
    session.setMarkdownSource(source, body);
    await session.changes.commit();
    rename.andCallThrough();
    expect(rename.callCount).toBe(1);
    expect(fs.readdirSync(path.join(profile, 'markdown-drafts'))).toEqual([]);
    expect(saved.body).toBe(body);
    expect(reopen()).toBe(null);
  });

  it('sends one separator before the signature of a Markdown forward', () => {
    const signatureAndQuote =
      '<signature id="initial">---<br>Team</signature><div class="gmail_quote"><br>Forward</div>';
    const generated = '\n        <br/>\n        <br/>' + signatureAndQuote;
    const forwarded = replaceMarkdownBody('GambleGrip works :)\n\n', generated);
    session.setMarkdownSource('GambleGrip works :)\n\n', forwarded);

    const [authored] = splitMarkdownBody(forwarded);
    expect(SendDraftTask.forSending(session.draft()).draft.body).toBe(
      authored + '<br>' + signatureAndQuote
    );
    expect(session.draft().body).toBe(forwarded);
    expect(SendDraftTask.forSending(new Message({ body: 'Hello' + generated })).draft.body).toBe(
      'Hello\n        <br>\n        <br>' + signatureAndQuote
    );
  });

  it('sends the current HTML unchanged when a signature or quote has changed outside the session', async () => {
    session.setMarkdownSource(source, body);
    await session.changes.commit();
    for (const current of [body.replace('Team', 'New'), body.replace('Quote', 'Updated')]) {
      saved.body = current;
      expect(reopen()).toBe(null);
      expect(session.changes.isDirty()).toBe(false);
      expect(session.draft().body).toBe(current);
      expect(SendDraftTask.forSending(session.draft()).draft.body).toBe(current);
    }
  });

  it('keeps a synced body in the ordinary editor after a subject edit', async () => {
    session.setMarkdownSource(source, body);
    await session.changes.commit();
    const current = '<p>Updated by another editor</p>';
    session._onDraftChanged({
      type: 'persist',
      objects: [new Message({ headerMessageId, body: current })],
    });
    expect(session.markdownSource).toBe(null);
    session.changes.add({ subject: 'A new subject' });
    await session.changes.commit();
    expect(reopen()).toBe(null);
    expect(session.draft().body).toBe(current);
  });

  it('updates the revision for a new signature but drops source on an unrelated body replacement', async () => {
    session.setMarkdownSource(source, body);
    await session.changes.commit();
    const signed = body.replace('Team', 'New');
    session.setMarkdownSource(source, signed);
    await session.changes.commit();
    expect(reopen()).toBe(source);
    expect(session.draft().body).toBe(signed);
    session.changes.add({ body: '<p>A translation</p>' });
    await session.changes.commit();
    expect(reopen()).toBe(null);
  });

  it('preserves an empty Markdown draft until the author switches back to rich text', async () => {
    session.setMarkdownSource('', '');
    await session.changes.commit();
    expect(reopen()).toBe('');
    session.setMarkdownSource(null, '');
    await session.changes.commit();
    expect(reopen()).toBe(null);
  });

  it('ignores incomplete local records and leaves plain-text drafts alone', async () => {
    session.setMarkdownSource(source, body);
    await session.changes.commit();
    saved.plaintext = true;
    expect(reopen()).toBe(null);
    saved.plaintext = false;
    const directory = path.join(profile, 'markdown-drafts');
    const file = path.join(directory, fs.readdirSync(directory)[0]);
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const key of ['source', 'html']) {
      fs.writeFileSync(file, JSON.stringify({ ...record, [key]: undefined }));
      expect(reopen()).toBe(null);
      expect(session.draft().body).toBe(body);
      expect(session.changes.isDirty()).toBe(false);
    }
  });

  it('keeps interrupted edits dirty and saves them on the next explicit commit', async () => {
    session.setMarkdownSource(source, body);
    const failure = new Error('Sync stopped before saving this change');
    (TaskQueue.waitForPerformLocal as jasmine.Spy).andReturn(Promise.reject(failure));
    expect(await session.changes.commit().catch((error) => error)).toBe(failure);
    expect(session.changes.isDirty()).toBe(true);
    expect(session.draft().body).toBe(body);
    expect(queued.callCount).toBe(1);

    (TaskQueue.waitForPerformLocal as jasmine.Spy).andCallFake((task) =>
      Promise.resolve({ ...task, status: 'remote' })
    );
    expect(await session.changes.commit().catch((error) => error)).toBeUndefined();
    expect(session.changes.isDirty()).toBe(false);
    expect(queued.callCount).toBe(2);
  });

  it('keeps the original draft when the destination save reports a local error', async () => {
    spyOn(AccountStore, 'accountForEmail').andReturn({ id: 'new-account' } as any);
    const draft = session.draft();
    draft.accountId = 'old-account';
    draft.id = 'old-id';
    draft.from = [new Contact({ email: 'second@example.test' })];
    (TaskQueue.waitForPerformLocal as jasmine.Spy).andCallFake(async (task) => ({
      ...task,
      status: 'complete',
      error: { key: 'no-drafts-folder' },
    }));
    const error = await session.ensureCorrectAccount().catch((failure) => failure);
    expect(error instanceof Error).toBe(true);
    expect(queued.callCount).toBe(1);
    expect(session.draft().id).toBe('old-id');
  });

  it('keeps an unsaved edit when changing From replaces the old account row', async () => {
    spyOn(AccountStore, 'accountForEmail').andReturn({ id: 'new-account' } as any);
    const draft = session.draft();
    draft.accountId = 'old-account';
    draft.id = 'old-id';
    draft.from = [new Contact({ email: 'second@example.test' })];
    session.setMarkdownSource(source, body);
    spyOn(DatabaseStore, 'findBy').andCallFake(async (_model, { accountId, headerMessageId }) => {
      expect(accountId).toBe('new-account');
      expect(headerMessageId).toBe(draft.headerMessageId);
      return new Message({ ...saved.toJSON(), id: 'new-id' });
    });
    await session.ensureCorrectAccount();
    expect(session.draft().accountId).toBe('new-account');
    expect(session.draft().id).toBe('new-id');
    expect(saved.accountId).toBe('new-account');
    expect(saved.headerMessageId).toBe(headerMessageId);
    expect(queued.callCount).toBe(2);
    const destroy = queued.argsForCall[1][0];
    expect(destroy instanceof DestroyDraftTask).toBe(true);
    expect(destroy.messageIds).toEqual(['old-id']);
    saved.id = 'new-id';
    expect(reopen()).toBe(source);
  });

  it('retains the source through Undo, unscheduling and failure until delivery succeeds', async () => {
    spyOn(AppEnv, 'isMainWindow').andReturn(false);
    session.setMarkdownSource(source, body);
    for (const isUndoSend of [true, false]) {
      session.changes.addPluginMetadata('send-later', {
        isUndoSend,
        expiration: new Date(2099, 0),
      });
      await session.changes.commit();
      expect(reopen()).toBe(source);
      session.changes.addPluginMetadata('send-later', { isUndoSend, expiration: null });
      await session.changes.commit();
      expect(reopen()).toBe(source);
    }
    Actions.draftDeliveryFailed({
      headerMessageId,
      threadId: null,
      errorMessage: 'Failed',
      errorDetail: '',
    });
    expect(reopen()).toBe(source);
    Actions.draftDeliverySucceeded({ headerMessageId, files: [] });
    expect(reopen()).toBe(null);
  });

  it('cleans only this draft and its interrupted writes on discard and delivery', async () => {
    spyOn(AppEnv, 'isComposerWindow').andReturn(false);
    session.setMarkdownSource(source, body);
    await session.changes.commit();
    session.teardown();
    const directory = path.join(profile, 'markdown-drafts');
    const file = path.join(directory, fs.readdirSync(directory)[0]);
    const orphan = file + '.local-01234567-89ab.bak';
    const other = path.join(directory, 'other.json.local-01234567-89ab.bak');
    fs.copyFileSync(file, orphan);
    fs.writeFileSync(other, 'another draft');
    Actions.destroyDraft({ headerMessageId, accountId: 'account', id: 'draft-id', files: [] });
    expect(reopen()).toBe(null);
    expect(fs.existsSync(orphan)).toBe(false);
    fs.writeFileSync(orphan, source);
    Actions.draftDeliverySucceeded({ headerMessageId, files: [] });
    expect(fs.existsSync(orphan)).toBe(false);
    expect(fs.readFileSync(other, 'utf8')).toBe('another draft');
  });

  it('removes a pristine Markdown record when closing a blank popout', async () => {
    spyOn(AppEnv, 'isMainWindow').andReturn(false);
    session.setMarkdownSource('', '');
    await session.changes.commit();
    saved.id = 'pristine-draft';
    saved.pristine = true;
    expect(reopen()).toBe('');
    const sessions = DraftStore._draftSessions;
    DraftStore._draftSessions = { [headerMessageId]: session };
    try {
      DraftStore._onBeforeUnload(() => {});
      expect(reopen()).toBe(null);
    } finally {
      DraftStore._draftSessions = sessions;
    }
  });

  describe('with HTML from an earlier renderer', () => {
    const oldSource = 'one\ntwo\n\nthree';
    const oldAuthored =
      '<div class="mailspring-markdown-body"><p style="margin:1em 0">one\ntwo</p>\n' +
      '<p style="margin:1em 0">three</p>\n</div>';
    const suffix = '<br/><signature id="a"><div>Team</div></signature><blockquote>Q</blockquote>';

    const type = (text: string) => session.setMarkdownDocument(parse(text));
    const receive = (body: string) =>
      session._onDraftChanged({
        type: 'persist',
        objects: [new Message({ headerMessageId, body })],
      });

    beforeEach(async () => {
      session.setMarkdownSource(oldSource, oldAuthored + suffix);
      await session.changes.commit();
      expect(reopen()).toBe(oldSource);
      queued.reset();
    });

    it('keeps and sends the saved HTML until the text changes', async () => {
      expect(session.draft().body).toBe(oldAuthored + suffix);
      await session.changes.commit();
      expect(queued.callCount).toBe(0);
      session.changes.add({ subject: 'A new subject' });
      await session.changes.commit();
      expect(saved.body).toBe(oldAuthored + suffix);
      expect(reopen()).toBe(oldSource);
      const sent = SendDraftTask.forSending(session.draft()).draft.body;
      expect(splitMarkdownBody(sent)[0]).toBe(oldAuthored);
    });

    it('renders the whole text again on the first edit and sends that', async () => {
      const text = oldSource + '!';
      type(text);
      const body = replaceMarkdownBody(text, suffix);
      expect(session.draft().body).toBe(body);
      await session.changes.commit();
      expect(saved.body).toBe(body);
      expect(reopen()).toBe(text);
      const sent = SendDraftTask.forSending(session.draft()).draft.body;
      expect(sent).toContain('<p style="margin:0">one<br>\ntwo</p>\n<div><br></div>\n');
      expect(sent).toContain('<div>Team</div></signature><blockquote>Q</blockquote>');
    });

    it('restores the saved HTML with the current signature when undo returns to its text', async () => {
      type(oldSource + '!');
      await session.changes.commit();
      receive(saved.body);
      const signed = suffix.replace('Team', 'New');
      session.setMarkdownSource(
        session.markdownSource,
        splitMarkdownBody(session.draft().body)[0] + signed
      );
      type(oldSource);
      expect(session.draft().body).toBe(oldAuthored + signed);
      await session.changes.commit();
      expect(saved.body).toBe(oldAuthored + signed);
      expect(reopen()).toBe(oldSource);
      expect(session.draft().body).toBe(oldAuthored + signed);
    });

    it('keeps the saved HTML when only the signature changes', () => {
      const signed = suffix.replace('Team', 'New');
      session.setMarkdownSource(oldSource, oldAuthored + signed);
      expect(session.draft().body).toBe(oldAuthored + signed);
    });

    it('publishes current HTML and generated content without rescanning the rendered body on edits', () => {
      const split = spyOn(markdownBody, 'splitMarkdownBody').andCallThrough();
      expect(session.markdownBodyParts()).toEqual([oldAuthored, suffix]);
      split.reset();

      for (const word of ['First', 'Second']) {
        const text = `**${word}**\n\n`;
        session.setMarkdownDocument(parse(text));
        const [authored, generated] = session.markdownBodyParts();
        expect(session.markdownSource).toBe(text);
        expect(authored).toContain(`<strong>${word}</strong>`);
        expect(authored).toContain('<div><br></div>');
        expect(generated).toBe(suffix);
        expect(session.draft().body).toBe(authored + suffix);
      }
      expect(split).not.toHaveBeenCalled();

      const signed = suffix.replace('Team', 'New');
      session.setMarkdownSource(session.markdownSource, session.markdownBodyParts()[0] + signed);
      session.setMarkdownDocument(parse(oldSource));
      expect(session.markdownBodyParts()).toEqual([oldAuthored, signed]);
      expect(session.draft().body).toBe(oldAuthored + signed);
    });

    it('does not restore HTML that another window has replaced', async () => {
      const text = 'from the pop-out';
      const body = replaceMarkdownBody(text, suffix);
      const popout = new DraftEditingSession(headerMessageId, saved.clone());
      popout.setMarkdownSource(text, body);
      await popout.changes.commit();
      popout.teardown();
      receive(body);
      expect(session.markdownSource).toBe(text);
      type(oldSource);
      expect(session.draft().body).toBe(replaceMarkdownBody(oldSource, suffix));
    });
  });
});
