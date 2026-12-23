import path from 'path';
import React from 'react';
import ReactDOM from 'react-dom';
import { webUtils } from 'electron';
import * as parser from '../../../../markdown-editor/parser.ts';
import ComposerView from '../../../internal_packages/composer/lib/composer-view';
import { Conversion } from '../../../src/components/composer-editor/composer-support';
import { ComposerEditorMarkdown } from '../../../src/components/composer-editor/composer-editor-markdown';
import { splitMarkdownBody } from '../../../src/components/composer-editor/markdown-body';

const editable = (container: HTMLElement) =>
  container.querySelector<HTMLElement>('[role="textbox"]');

const insert = (element: HTMLElement, data: string) =>
  element.dispatchEvent(
    new InputEvent('beforeinput', {
      cancelable: true,
      bubbles: true,
      inputType: 'insertText',
      data,
    })
  );

function primaryKey(element: HTMLElement, key: string) {
  element.dispatchEvent(
    new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      metaKey: process.platform === 'darwin',
      ctrlKey: process.platform !== 'darwin',
    })
  );
}

describe('ComposerEditorMarkdown', () => {
  let host: HTMLElement;
  let editor: ComposerEditorMarkdown;
  let onChange: jasmine.Spy;
  let onFileReceived: jasmine.Spy;

  const render = (source: string, body = '', readOnly = false) => {
    ReactDOM.render(
      <ComposerEditorMarkdown
        ref={(component) => {
          editor = component;
        }}
        source={source}
        bodyParts={splitMarkdownBody(body)}
        readOnly={readOnly}
        onChange={onChange}
        onFileReceived={onFileReceived}
      />,
      host
    );
  };

  beforeEach(() => {
    spyOn(AppEnv.config, 'get').andCallFake((key) => key === 'core.composing.spellcheck');
    host = document.createElement('div');
    document.body.append(host);
    onChange = jasmine.createSpy('onChange');
    onFileReceived = jasmine.createSpy('onFileReceived');
  });

  afterEach(() => {
    ReactDOM.unmountComponentAtNode(host);
    host.remove();
  });

  for (const [kind, forwarded, suffix] of [
    ['reply', false, ''],
    ['forward', true, ''],
    ['reply with an inline quote', false, '<div>After</div>'],
  ] as const) {
    it(`applies rich text quote defaults when switching from Markdown with a ${kind}`, () => {
      const body = `<div>Before</div><blockquote>Original</blockquote>${suffix}`;
      const draft = {
        body,
        bodyEditorState: Conversion.convertFromHTML(body),
        isForwarded: () => forwarded,
      };
      const session = {
        markdownSource: '',
        draft: () => draft,
        setMountedEditor: () => {},
        setMarkdownSource(source: string | null) {
          this.markdownSource = source;
        },
      };
      const composer = new ComposerView({ draft, session } as any);
      spyOn(composer, 'setState').andCallFake((state) => Object.assign(composer.state, state));

      composer._onToggleMarkdown();

      expect(session.markdownSource).toBe(null);
      expect(composer.state.quotedTextPresent).toBe(true);
      expect(composer.state.quotedTextHidden).toBe(kind === 'reply');
    });
  }

  it('passes one parsed document to the draft session for each edit', () => {
    const parse = spyOn(parser, 'parse').andCallThrough();
    const quote = '<blockquote>Quoted message</blockquote>';
    const draft = { body: quote };
    const session = {
      headerMessageId: 'markdown-parse-test',
      markdownSource: '',
      draft: () => draft,
      setMarkdownDocument: jasmine.createSpy('setMarkdownDocument'),
    };
    const composer = new ComposerView({ draft, session } as any);
    onChange.andCallFake(composer._onChangeMarkdown);
    render('', draft.body);
    editor.focus();
    parse.reset();

    insert(editable(host), '**Hello**');

    expect(parse.callCount).toBe(1);
    expect(session.setMarkdownDocument.callCount).toBe(1);
    expect(session.setMarkdownDocument.mostRecentCall.args[0].source).toBe('**Hello**');
  });

  it('reports source synchronously, keeps local undo through the host echo and clears undo on replacement', () => {
    render('Hello');
    const body = editable(host);
    expect(body?.getAttribute('aria-label')).toBe('Message body');
    expect(body?.spellcheck).toBe(true);
    if (!body) return;

    editor.focus();
    expect(document.activeElement).toBe(body);
    document.getSelection().collapse(body.querySelector('p').firstChild, 5);
    insert(body, '!');
    expect(onChange.mostRecentCall.args[0].source).toBe('Hello!');
    render('Hello!');
    primaryKey(body, 'z');
    expect(onChange.mostRecentCall.args[0].source).toBe('Hello');
    render('Hello');
    render('Updated elsewhere');
    onChange.reset();
    primaryKey(body, 'z');
    expect(body.textContent).toContain('Updated elsewhere');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('dispatches Outlook send while keeping local undo out of the application keymap', () => {
    render('Hello');
    const body = editable(host);
    const send = jasmine.createSpy('send');
    const undo = jasmine.createSpy('undo');
    const listeners = AppEnv.commands.add(host, {
      'composer:send-message': send,
      'core:undo': undo,
    });
    const outlook = AppEnv.keymaps.loadKeymap(
      path.join(AppEnv.getLoadSettings().resourcePath, 'keymaps', 'templates', 'Outlook.json'),
      { layer: 'template' }
    );
    const primary = process.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true };
    const press = (type: string, key: string, which: number, modifiers: KeyboardEventInit) => {
      const event = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...modifiers });
      Object.defineProperty(event, 'which', { value: which });
      body.dispatchEvent(event);
    };
    try {
      editor.focus();
      press('keydown', 'z', 90, primary);
      press('keydown', 's', 83, { altKey: true });
      press('keypress', 's', 115, { altKey: true });
      expect(undo).not.toHaveBeenCalled();
      expect(send.callCount).toBe(1);
    } finally {
      listeners.dispose();
      outlook.dispose();
    }
  });

  it('sends Edit menu undo and redo to the focused Markdown editor', () => {
    render('Hello');
    const body = editable(host);
    editor.focus();
    document.getSelection().collapse(body.querySelector('p').firstChild, 5);
    insert(body, '!');

    AppEnv.commands.dispatch('core:undo');
    expect(body.textContent).toBe('Hello');
    AppEnv.commands.dispatch('core:redo');
    expect(body.textContent).toBe('Hello!');
  });

  it('keeps focus and refuses input while the draft is locked', () => {
    render('**Hello**');
    const body = editable(host);
    expect(body).toBeTruthy();
    if (!body) return;

    editor.focus();
    render('**Hello**', '', true);
    expect(document.activeElement).toBe(body);
    expect(body.contentEditable).toBe('false');
    expect(body.querySelector('.md-mark.md-on')).toBeNull();
    insert(body, '!');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps the cursor when the host renders, without React reading the whole draft', () => {
    render('Hello');
    const body = editable(host);
    const text = body.querySelector('p').firstChild;
    editor.focus();
    document.getSelection().collapse(text, 3);

    // React starts from `window.getSelection` to save a selection. The editor uses `document`.
    const saveSelection = spyOn(window, 'getSelection').andCallThrough();
    render('Hello', '<blockquote>Quoted message</blockquote>');
    expect(saveSelection).not.toHaveBeenCalled();

    const { anchorNode, anchorOffset } = document.getSelection();
    expect(anchorNode).toBe(text);
    expect(anchorOffset).toBe(3);
    expect(document.activeElement).toBe(body);
  });

  it('can be edited again once the draft is unlocked', () => {
    render('Hello', '', true);
    const body = editable(host);
    expect(body.isContentEditable).toBe(false);
    render('Hello');
    expect(body.isContentEditable).toBe(true);
    editor.focus();
    insert(body, 'Oh ');
    expect(onChange.mostRecentCall.args[0].source).toBe('Oh Hello');
  });

  it('attaches a pasted file once without inserting clipboard text', () => {
    render('Hello');
    const body = editable(host);
    expect(body).toBeTruthy();
    if (!body) return;

    spyOn(webUtils, 'getPathForFile').andReturn('/fixtures/photo.png');
    const data = new DataTransfer();
    data.items.add(new File(['image'], 'photo.png', { type: 'image/png' }));
    data.setData('text/plain', 'photo.png');
    body.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data })
    );
    expect(onFileReceived.callCount).toBe(1);
    expect(onFileReceived).toHaveBeenCalledWith('/fixtures/photo.png');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows the same automatic signature gap as the sent message', () => {
    render(
      'Hello\n\n',
      '<div class="mailspring-markdown-body"><p>Hello</p><div><br></div></div>' +
        '<br><br><signature id="sample">Signature</signature>'
    );
    const frame = host.querySelector('iframe');
    waitsFor(() => !!frame?.contentDocument?.querySelector('signature'), 'generated signature');
    runs(() => {
      expect(frame.contentDocument.querySelectorAll('br').length).toBe(1);
    });
  });

  it('keeps the generated quote in a script-free frame when authored HTML changes', () => {
    render('Hello');
    expect(host.querySelector('iframe')).toBeNull();
    const quote = '<blockquote>Quoted message</blockquote>';
    render('Hello', `<div class="mailspring-markdown-body"><p>Hello</p></div>${quote}`);
    const frame = host.querySelector('iframe');
    expect(frame?.getAttribute('sandbox')).toBe('allow-same-origin');
    if (!frame) return;

    waitsFor(() => !!frame.contentDocument?.querySelector('blockquote'), 'generated content');
    runs(() => {
      const shownQuote = frame.contentDocument.querySelector('blockquote');
      expect(frame.contentDocument.body.textContent).toBe('Quoted message');
      render('Hello!', `<div class="mailspring-markdown-body"><p>Hello!</p></div>${quote}`);
      expect(frame.contentDocument.querySelector('blockquote')).toBe(shownQuote);
    });
  });
});
