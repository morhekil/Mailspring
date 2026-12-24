import React from 'react';
import ReactDOM from 'react-dom';
import { Contact, Message, Thread } from 'mailspring-exports';
import * as ThreadListColumns from '../lib/thread-list-columns';
import { threadAriaLabel } from '../lib/thread-list-aria-utils';

const layouts = { wide: ThreadListColumns.Wide, narrow: ThreadListColumns.Narrow };

function message(props: Partial<Message> = {}) {
  return new Message({
    id: 'original',
    accountId: TEST_ACCOUNT_ID,
    threadId: 'conversation',
    subject: 'Quarterly plan',
    date: new Date(1415814587000),
    ...props,
  });
}

function conversation(messages: Message[]) {
  const thread = new Thread({
    id: 'conversation',
    accountId: TEST_ACCOUNT_ID,
    subject: 'Quarterly plan',
    participants: [],
  });
  return Object.assign(thread, { __messages: messages });
}

describe('Thread list action markers', function () {
  beforeEach(function () {
    this.container = document.createElement('div');
    this.markers = (row: Thread | Message, columns: typeof ThreadListColumns.Wide) => {
      ReactDOM.render(
        <div>
          {columns.map((column) => (
            <div key={column.name}>{column.resolver(row)}</div>
          ))}
        </div>,
        this.container
      );
      const icons = this.container.querySelectorAll('.message-action-markers [role="img"]');
      return Array.from(icons as NodeListOf<Element>).map((el) => el.getAttribute('aria-label'));
    };
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(this.container);
  });

  for (const [name, columns] of Object.entries(layouts)) {
    describe(`in the ${name} layout`, function () {
      it('leaves a message without actions unmarked', function () {
        expect(this.markers(message(), columns)).toEqual([]);
        expect(this.container.querySelector('.message-action-markers')).toBe(null);
      });

      it('gives each action its own marker', function () {
        expect(this.markers(message({ replied: true }), columns)).toEqual(['Replied']);
        expect(this.markers(message({ forwarded: true }), columns)).toEqual(['Forwarded']);
        expect(this.markers(message({ redirected: true }), columns)).toEqual(['Redirected']);
      });

      it('keeps every marker on a starred, unread message', function () {
        const row = message({
          redirected: true,
          forwarded: true,
          replied: true,
          starred: true,
          unread: true,
        });
        expect(this.markers(row, columns)).toEqual(['Replied', 'Forwarded', 'Redirected']);
      });

      it('combines the actions of a grouped conversation, one marker per action', function () {
        const row = conversation([
          message({ id: 'first', replied: true }),
          message({ id: 'second', replied: true, redirected: true }),
          message({ id: 'draft', draft: true, forwarded: true }),
        ]);
        expect(this.markers(row, columns)).toEqual(['Replied', 'Redirected']);
      });
    });
  }

  it('reads the star slot as a star only, whoever sent the last message', function () {
    const isMe = jasmine.createSpy('isMe').andReturn(true);
    const sent = message({ id: 'sent', subject: 'Fwd: Quarterly plan' });
    sent.from = [Object.assign(new Contact({ email: TEST_ACCOUNT_EMAIL }), { isMe })];
    const row = conversation([message({ replied: true }), sent]);

    expect(this.markers(row, ThreadListColumns.Wide)).toEqual(['Replied']);
    const star = this.container.querySelector('.thread-icon[role="button"]');
    expect(star.className).not.toMatch(/replied|forwarded/);
  });

  it('names the actions in the row label read by screen readers', function () {
    const row = conversation([
      message({ id: 'first', redirected: true }),
      message({ id: 'second', replied: true }),
    ]);
    expect(threadAriaLabel(row)).toContain('Replied, Redirected');
    expect(threadAriaLabel(row)).not.toContain('Forwarded');
    expect(threadAriaLabel(conversation([message()]))).not.toMatch(/Replied|Forwarded|Redirected/);
  });
});
