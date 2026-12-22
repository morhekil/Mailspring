import { ComponentRegistry, Message } from 'mailspring-exports';
import { activate, deactivate } from '../lib/main';

describe('unsubscribe links in the message body', () => {
  beforeEach(activate);
  afterEach(deactivate);

  function render(message: Message) {
    const header = ComponentRegistry.findComponentByName(
      'UnsubscribeContainer'
    ) as React.FunctionComponent<{ message: Message }>;
    return header({ message });
  }

  it('finds a contextual link among many links without blocking a reply', () => {
    const message = new Message({
      id: 'list-context',
      body:
        '<p>To unsubscribe, <a href="https://example.com/leave">click here</a>.</p>' +
        '<p>Read <a href="https://example.com/article">this</a> article.</p>'.repeat(500) +
        '<blockquote><a href="https://example.com/unsubscribe">Old list</a></blockquote>',
    });
    const start = performance.now();
    const result = render(message);
    expect(performance.now() - start).toBeLessThan(100);
    expect(result.props.option.uri).toBe('https://example.com/leave');
  });

  it('prefers the last explicit URL over contextual matches and quoted links', () => {
    const result = render(
      new Message({
        id: 'list-url',
        body:
          '<p><a href="https://example.com/unsubscribe/first">First</a></p>' +
          '<p><a href="https://example.com/unsubscribe/last">Last</a></p>' +
          '<p>Opt out <a href="https://example.com/leave">here</a>.</p>' +
          '<blockquote><a href="https://example.com/unsubscribe/old">Old</a></blockquote>',
      })
    );
    expect(result.props.method).toBe('body-link');
    expect(result.props.option.uri).toBe('https://example.com/unsubscribe/last');
  });

  it('prefers a one-click header over an explicit link in the body', () => {
    const result = render(
      new Message({
        id: 'list-header',
        listUnsubscribe: '<https://example.com/header>',
        listUnsubscribePost: 'List-Unsubscribe=One-Click',
        body: '<a href="https://example.com/unsubscribe">Leave</a>',
      })
    );
    expect(result.props.method).toBe('one-click');
    expect(result.props.option.uri).toBe('https://example.com/header');
  });
});
