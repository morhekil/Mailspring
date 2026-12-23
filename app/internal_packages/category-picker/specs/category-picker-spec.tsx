import React from 'react';
import ReactDOM from 'react-dom';
import ReactTestUtils from 'react-dom/test-utils';
import MovePickerPopover from '../lib/move-picker-popover';

import {
  Folder,
  Label,
  Thread,
  Actions,
  AccountStore,
  CategoryStore,
  FocusedPerspectiveStore,
  MailboxPerspective,
  MailspringTestUtils,
  TaskQueue,
} from 'mailspring-exports';

import { Categories } from 'mailspring-observables';
import * as accountMove from '../../../src/services/move-between-accounts';

describe('MovePickerPopover', function () {
  beforeEach(() => (CategoryStore._categoryCache = {}));

  const setupFor = function () {
    this.account = {
      id: TEST_ACCOUNT_ID,
    };

    this.inboxCategory = new Folder({
      id: 'id-123',
      role: 'inbox',
      path: 'INBOX',
      accountId: TEST_ACCOUNT_ID,
    });
    this.archiveCategory = new Folder({
      id: 'id-456',
      role: 'archive',
      path: 'ArCHIVe',
      accountId: TEST_ACCOUNT_ID,
    });
    this.userCategory = new Folder({
      id: 'id-789',
      role: null,
      path: 'MyCategory',
      accountId: TEST_ACCOUNT_ID,
    });

    const observable = MailspringTestUtils.mockObservable(
      [this.inboxCategory, this.archiveCategory, this.userCategory],
      {}
    );
    (observable as any).sort = () => observable;

    spyOn(Categories, 'forAccount').andReturn(observable);
    spyOn(CategoryStore, 'getCategoryByRole').andReturn(this.inboxCategory);
    spyOn(AccountStore, 'accountForItems').andReturn(this.account);
    spyOn(Actions, 'closePopover');

    // By default we're going to set to "inbox". This has implications for
    // what categories get filtered out of the list.
    spyOn(FocusedPerspectiveStore, 'current').andCallFake(() => {
      return MailboxPerspective.forCategory(this.inboxCategory);
    });
  };

  const setupForCreateNew = function () {
    setupFor.call(this);

    this.testThread = new Thread({
      id: 't1',
      subject: 'fake',
      accountId: TEST_ACCOUNT_ID,
      categories: [],
      folders: [this.inboxCategory],
      labels: [],
    });
    this.picker = ReactTestUtils.renderIntoDocument(
      <MovePickerPopover threads={[this.testThread]} account={this.account} />
    );
  };

  describe('when using folders', function () {
    beforeEach(function () {
      setupFor.call(this);

      this.testThread = new Thread({
        id: 't1',
        subject: 'fake',
        accountId: TEST_ACCOUNT_ID,
        categories: [],
        folders: [],
        labels: [],
      });
      this.picker = ReactTestUtils.renderIntoDocument(
        <MovePickerPopover threads={[this.testThread]} account={this.account} />
      );
    });

    it('lists the desired categories', function () {
      const data = this.picker.state.categoryData;
      // NOTE: The inbox category is not included here because it's the
      // currently focused category, which gets filtered out of the list.
      expect(data.length).toBe(3);

      expect(data[0].id).toBe('id-456');
      expect(data[0].category.role).toBe('archive');
      expect(data[0].category).toBe(this.archiveCategory);

      expect(data[1].divider).toBe(true);
      expect(data[1].id).toBe('category-divider');

      expect(data[2].id).toBe('id-789');
      expect(data[2].category.role).toBeNull();
      expect(data[2].category).toBe(this.userCategory);
    });
  });

  it("lists the other inbox when moving one account's message from All Inboxes", function () {
    setupFor.call(this);
    const otherInbox = new Folder({
      id: 'foreign-inbox',
      accountId: 'foreign',
      role: 'inbox',
      path: 'INBOX',
    });
    const observable = MailspringTestUtils.mockObservable([this.inboxCategory, otherInbox], {});
    (observable as any).sort = () => observable;
    (Categories.forAccount as any).andReturn(observable);
    (FocusedPerspectiveStore.current as any).andReturn(
      MailboxPerspective.forCategories([this.inboxCategory, otherInbox])
    );
    spyOn(AccountStore, 'accountForId').andCallFake((id) => ({
      id,
      emailAddress: `${id}@example.test`,
    }));
    spyOn(CategoryStore, 'getTrashCategory').andReturn(
      new Folder({ role: 'trash', path: 'Trash' })
    );
    let picker: MovePickerPopover;
    ReactTestUtils.renderIntoDocument(
      <MovePickerPopover
        ref={(component) => {
          picker = component;
        }}
        threads={[new Thread({ id: 't1', accountId: TEST_ACCOUNT_ID })]}
        account={this.account}
      />
    );
    const ids = picker.state.categoryData.map((row) => row.category?.id);
    expect(ids).toContain(otherInbox.id);
    expect(ids).not.toContain(this.inboxCategory.id);
  });

  it('matches folder paths and ignores account labels, names and addresses', function () {
    setupFor.call(this);
    const foreign = new Label({
      id: 'foreign-2026',
      path: 'Clients/Travel/2026',
      accountId: 'foreign',
    });
    const local = new Folder({
      id: 'local-2026',
      path: 'Clients/Travel/2026',
      accountId: TEST_ACCOUNT_ID,
    });
    const redstar = new Folder({
      id: 'redstar',
      path: 'INBOX/redstar',
      accountId: TEST_ACCOUNT_ID,
    });
    const observable = MailspringTestUtils.mockObservable([local, foreign, redstar], {});
    (observable as any).sort = () => observable;
    (Categories.forAccount as any).andReturn(observable);
    spyOn(AccountStore, 'accountForId').andCallFake((id) => ({
      label: id === 'foreign' ? 'Work Mail' : 'Personal Mail',
      name: 'Example Person',
      emailAddress: `${id}@redstarpoker.test`,
    }));
    spyOn(CategoryStore, 'getTrashCategory').andReturn(
      new Folder({ role: 'trash', path: 'Trash' })
    );
    const thread = new Thread({ id: 't1', accountId: TEST_ACCOUNT_ID });
    const picker = ReactTestUtils.renderIntoDocument(
      React.createElement(MovePickerPopover, { threads: [thread], account: this.account })
    );
    const view = ReactDOM.findDOMNode(picker) as Element;
    expect(view.textContent).toContain('Work Mail');
    expect(view.textContent).not.toContain('Personal Mail');
    expect(view.querySelector('.move-destination-account').textContent).toBe('Work Mail');
    const input = view.querySelector('input');
    const search = (value: string) => {
      ReactTestUtils.Simulate.change(input, { target: { value } } as any);
      return Array.from(view.querySelectorAll('.category-item:not(.category-create-new)')).map(
        (row) => row.textContent
      );
    };
    expect(search('redstar')).toEqual(['INBOX/redstar']);
    expect(search('Work')).toEqual([]);
    expect(search('Person')).toEqual([]);
    expect(search('Clients 2026').length).toBe(2);
    expect(view.textContent).toContain('Work Mail');
    expect(view.textContent).not.toContain('Personal Mail');
  });

  describe('recent move destinations', function () {
    let open;
    let folder;
    let foreign;
    let trash;
    let spam;
    let recentNames;
    let finish;

    beforeEach(function () {
      setupFor.call(this);
      const path = 'Clients/Travel/2026';
      folder = new Folder({ id: 'local-2026', path, accountId: TEST_ACCOUNT_ID });
      foreign = new Label({ id: 'foreign-2026', path, accountId: 'foreign' });
      trash = new Folder({ id: 'trash', role: 'trash', path: 'Bin', accountId: TEST_ACCOUNT_ID });
      spam = new Folder({ id: 'spam', role: 'spam', path: 'Spam', accountId: TEST_ACCOUNT_ID });
      spyOn(AccountStore, 'accountForId').andCallFake((id) => ({
        emailAddress: `${id}@example.test`,
      }));
      spyOn(CategoryStore, 'getTrashCategory').andReturn(trash);
      const thread = new Thread({ id: 't1', accountId: TEST_ACCOUNT_ID, labels: [] });
      open = (categories = [this.archiveCategory, folder, foreign, trash, spam]) => {
        const observable = MailspringTestUtils.mockObservable(categories, {});
        (observable as any).sort = () => observable;
        (Categories.forAccount as any).andReturn(observable);
        return ReactTestUtils.renderIntoDocument(
          React.createElement(MovePickerPopover, { threads: [thread], account: this.account })
        );
      };
      recentNames = (picker: MovePickerPopover) => {
        const view = ReactDOM.findDOMNode(picker) as Element;
        const options = [...view.querySelectorAll('[role="option"]')];
        return options.map((option) => option.textContent);
      };
      spyOn(TaskQueue, 'queueAndWaitForLocal').andCallFake(async (task) => ({
        ...task,
        status: 'remote',
      }));
      spyOn(TaskQueue, 'waitForPerformRemote').andCallFake(() => finish);
    });

    afterEach(() => localStorage.removeItem('recent-move-destinations'));

    it('promotes confirmed moves once each and skips missing, ineligible and special folders', function () {
      waitsForPromise(async () => {
        finish = Promise.resolve({ status: 'complete' });
        const picker = open();
        await picker._onMoveToCategory({ category: folder });
        await picker._onMoveToCategory({ category: this.archiveCategory });
        await picker._onMoveToCategory({ category: trash });
        await picker._onMoveToCategory({ category: spam });
        await picker._onMoveToCategory({ category: folder });

        const reopened = open();
        expect(recentNames(reopened).slice(0, 2)).toEqual(['Clients/Travel/2026', 'ArCHIVe']);
        expect(
          recentNames(reopened).filter((row) => row.includes('Clients/Travel/2026')).length
        ).toBe(2);
        expect(recentNames(reopened).join(' ')).toContain('Bin');
        expect(recentNames(reopened).join(' ')).toContain('Spam');

        expect(recentNames(open([this.archiveCategory, foreign, spam, trash]))[0]).toContain(
          'ArCHIVe'
        );
        this.inboxCategory = folder;
        expect(recentNames(open())[0]).toContain('ArCHIVe');
        expect(recentNames(open())).not.toContain('Clients/Travel/2026');
      });
    });

    it('ranks a cross-account move after it finishes and ignores failed moves', function () {
      waitsForPromise(async () => {
        finish = Promise.resolve({ status: 'complete' });
        const picker = open();
        await picker._onMoveToCategory({ category: folder });

        finish = Promise.resolve({ status: 'complete', error: { message: 'Move failed' } });
        await picker._onMoveToCategory({ category: this.archiveCategory });
        finish = Promise.resolve({ status: 'cancelled' });
        await picker._onMoveToCategory({ category: this.archiveCategory });

        let completeTransfer;
        const transferred = new Promise<void>((resolve) => (completeTransfer = resolve));
        const move = spyOn(accountMove, 'moveBetweenAccounts').andReturn(transferred);
        spyOn(accountMove, 'reportMoveFailure');
        const pending = picker._onMoveToCategory({ category: foreign });
        expect(recentNames(open())[0]).toBe('Clients/Travel/2026');
        completeTransfer();
        await pending;
        expect(recentNames(open())[0]).toBe('Clients/Travel/2026foreign@example.test');

        move.andReturn(Promise.reject(new Error('Import failed')));
        const failed = new Folder({ id: 'other-foreign', path: 'Other', accountId: 'foreign' });
        await picker._onMoveToCategory({ category: failed });
        expect(recentNames(open([failed, foreign]))[0]).toBe(
          'Clients/Travel/2026foreign@example.test'
        );
        expect(accountMove.reportMoveFailure).toHaveBeenCalled();

        (CategoryStore.getTrashCategory as jasmine.Spy).andReturn(null);
        expect(recentNames(open())[0]).toBe('Clients/Travel/2026');
        expect(recentNames(open()).join(' ')).not.toContain('foreign@example.test');
      });
    });
  });

  describe("'create new' item", function () {
    beforeEach(function () {
      setupForCreateNew.call(this);
    });

    it('is not visible when the search box is empty', function () {
      const count = ReactTestUtils.scryRenderedDOMComponentsWithClass(
        this.picker,
        'category-create-new'
      ).length;
      expect(count).toBe(0);
    });

    it('is visible when the search box has text', function () {
      const inputNode = ReactDOM.findDOMNode(
        ReactTestUtils.scryRenderedDOMComponentsWithTag(this.picker, 'input')[0]
      );
      ReactTestUtils.Simulate.change(
        inputNode as Element,
        { target: { value: 'calendar' } } as any
      );
      const count = ReactTestUtils.scryRenderedDOMComponentsWithClass(
        this.picker,
        'category-create-new'
      ).length;
      expect(count).toBe(1);
    });

    it("shows folder icon if we're using exchange", function () {
      const inputNode = ReactDOM.findDOMNode(
        ReactTestUtils.scryRenderedDOMComponentsWithTag(this.picker, 'input')[0]
      );
      ReactTestUtils.Simulate.change(
        inputNode as Element,
        { target: { value: 'calendar' } } as any
      );
      const count = ReactTestUtils.scryRenderedDOMComponentsWithClass(
        this.picker,
        'category-create-new-folder'
      ).length;
      expect(count).toBe(1);
    });
  });

  describe('_onSelectCategory', function () {
    beforeEach(function () {
      setupForCreateNew.call(this);
      spyOn(Actions, 'queueTask');
    });

    it('closes the popover', function () {
      this.picker._onSelectCategory({ category: this.archiveCategory });
      expect(Actions.closePopover).toHaveBeenCalled();
    });

    describe('when selecting a folder', () =>
      it('queues a ChangeFolderTask to move the threads', function () {
        this.picker._onSelectCategory({ category: this.archiveCategory });
        expect(Actions.queueTask).toHaveBeenCalled();
        const task = (Actions.queueTask as any).calls[0].args[0];
        expect(task.constructor.name).toBe('ChangeFolderTask');
        expect(task.folder).toBe(this.archiveCategory);
        expect(task.threadIds).toEqual([this.testThread.id]);
      }));

    describe('when selecting a label', () =>
      it('queues a ChangeLabelsTask to apply the label', function () {
        const labelCategory = new Label({
          id: 'lbl-1',
          path: 'MyLabel',
          accountId: TEST_ACCOUNT_ID,
        });
        this.picker._onSelectCategory({ category: labelCategory });
        expect(Actions.queueTask).toHaveBeenCalled();
        const task = (Actions.queueTask as any).calls[0].args[0];
        expect(task.constructor.name).toBe('ChangeLabelsTask');
        expect(task.labelsToAdd).toEqual([labelCategory]);
        expect(task.threadIds).toEqual([this.testThread.id]);
      }));

    describe('when selecting a new category', function () {
      beforeEach(function () {
        this.input = { newCategoryItem: true };
        this.picker.setState({ searchValue: 'teSTing!' });
      });

      it('queues a new syncback task for creating a category', function () {
        this.picker._onSelectCategory(this.input);
        expect(Actions.queueTask).toHaveBeenCalled();
        const syncbackTask = (Actions.queueTask as any).calls[0].args[0];
        expect(syncbackTask.constructor.name).toBe('SyncbackCategoryTask');
        expect(syncbackTask.path).toBe('teSTing!');
        expect(syncbackTask.accountId).toBe(TEST_ACCOUNT_ID);
      });

      it('queues a move task after the new category is saved', function () {
        const createdFolder = new Folder({
          id: 'created-1',
          path: 'teSTing!',
          accountId: TEST_ACCOUNT_ID,
        });
        let resolveSave: any = null;
        spyOn(TaskQueue, 'waitForPerformRemote').andCallFake(function (task) {
          expect(task.constructor.name).toBe('SyncbackCategoryTask');
          return new Promise(function (resolve) {
            resolveSave = resolve;
          });
        });

        this.picker._onSelectCategory(this.input);

        waitsFor(() => (Actions.queueTask as any).callCount > 0);

        runs(function () {
          // Simulate the syncback task completing with the created folder.
          resolveSave({ created: createdFolder });
        });

        waitsFor(() => (Actions.queueTask as any).callCount > 1);

        runs(function () {
          const moveTask = (Actions.queueTask as any).calls[1].args[0];
          expect(moveTask.constructor.name).toBe('ChangeFolderTask');
          expect(moveTask.folder).toBe(createdFolder);
          expect(moveTask.threadIds).toEqual([this.testThread.id]);
        });
      });
    });
  });
});
