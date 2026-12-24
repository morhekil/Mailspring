import React from 'react';
import ReactDOM from 'react-dom';
import { Contact, Message, Thread } from 'mailspring-exports';
import MessageItem from '../lib/message-item';

const thread = new Thread({ id: 'conversation', accountId: TEST_ACCOUNT_ID });

function message(props: Partial<Message> = {}) {
  return new Message({
    id: 'original',
    accountId: TEST_ACCOUNT_ID,
    threadId: thread.id,
    from: [new Contact({ name: 'Ada Example', email: 'ada@example.test' })],
    to: [new Contact({ name: 'Ben Example', email: 'ben@example.test' })],
    subject: 'Quarterly plan',
    snippet: 'The plan is attached.',
    body: '<p>The plan is attached.</p>',
    date: new Date(1415814587000),
    ...props,
  });
}

describe('Message action markers in the reader', function () {
  beforeEach(function () {
    this.container = document.createElement('div');
    this.markers = (shown: Message, collapsed: boolean) => {
      ReactDOM.render(
        <MessageItem
          thread={thread}
          message={shown}
          messages={[shown]}
          collapsed={collapsed}
          pending={false}
          isMostRecent={false}
          className="message-item-wrap"
        />,
        this.container
      );
      const icons = this.container.querySelectorAll('.message-action-markers [role="img"]');
      return Array.from(icons as NodeListOf<Element>).map((el) => el.getAttribute('aria-label'));
    };
  });

  afterEach(function () {
    ReactDOM.unmountComponentAtNode(this.container);
  });

  for (const collapsed of [false, true]) {
    describe(collapsed ? 'on a collapsed message' : 'on an expanded message', function () {
      it('shows nothing until an action is taken', function () {
        expect(this.markers(message(), collapsed)).toEqual([]);
      });

      it('adds each action as it is recorded and keeps the earlier ones', function () {
        expect(this.markers(message({ replied: true }), collapsed)).toEqual(['Replied']);
        expect(this.markers(message({ replied: true, redirected: true }), collapsed)).toEqual([
          'Replied',
          'Redirected',
        ]);
        expect(
          this.markers(message({ replied: true, redirected: true, forwarded: true }), collapsed)
        ).toEqual(['Replied', 'Forwarded', 'Redirected']);
      });
    });
  }

  it('keeps the markers out of the message controls', function () {
    this.markers(message({ replied: true }), false);
    expect(this.container.querySelector('.message-action-markers')).not.toBe(null);
    expect(this.container.querySelector('.message-actions-wrap .message-action-markers')).toBe(
      null
    );
    expect(this.container.querySelector('.message-action-markers').closest('button')).toBe(null);
  });
});
