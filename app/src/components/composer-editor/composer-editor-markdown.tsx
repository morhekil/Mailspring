import React from 'react';
import { localized } from 'mailspring-exports';
import { mount, type Editor } from '../../../../markdown-editor/editor.ts';
import type { MarkdownDocument } from '../../../../markdown-editor/parser.ts';
import EmailFrameStylesStore from '../../../internal_packages/message-list/lib/email-frame-styles-store';
import { localPathForEditorFile } from './composer-editor';
import { markdownSignatureSpacing, splitMarkdownBody } from './markdown-body';

interface MarkdownEditorProps {
  source: string;
  body: string;
  readOnly: boolean;
  onChange: (markdown: MarkdownDocument) => void;
  onFileReceived: (path: string | Promise<string>) => void;
}

// The parent patches this script-free frame. Message HTML never enters the editable DOM.
const frameDocument = `<!doctype html><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src mailspring:; img-src data:; form-action 'none'; base-uri 'none'">
  <style id="email-styles"></style>
  <style>
    html { overflow-y: auto; }
    .frame-content { display: flow-root; }
    img, table { max-width: 100%; }
    pre { white-space: pre-wrap; }
  </style><div class="frame-content"></div>`;

class MarkdownSuffix extends React.PureComponent<{
  html: string;
  colorScheme: 'dark' | 'light';
}> {
  private frame = React.createRef<HTMLIFrameElement>();
  private content: HTMLElement;
  private resize: ResizeObserver;
  private pendingResize = 0;
  private unlisten: () => void;
  private styles: HTMLElement;

  componentDidUpdate(previous: Readonly<MarkdownSuffix['props']>) {
    if (previous.colorScheme !== this.props.colorScheme) this.applyScheme();
    if (this.content && previous.html !== this.props.html) this.updateContent();
  }

  componentWillUnmount() {
    cancelAnimationFrame(this.pendingResize);
    this.resize?.disconnect();
    this.unlisten?.();
  }

  private applyStyles = () => {
    const { themeStyles, renderModeStyles } = EmailFrameStylesStore.styles();
    this.styles.textContent = themeStyles + renderModeStyles;
  };

  private applyScheme() {
    this.content?.ownerDocument.documentElement.style.setProperty(
      'color-scheme',
      this.props.colorScheme,
      'important'
    );
  }

  private updateContent() {
    this.content.innerHTML = this.props.html;
    for (const link of this.content.querySelectorAll<HTMLElement>('a[href], area[href]')) {
      link.tabIndex = -1;
    }
  }

  private onLoad = () => {
    const frame = this.frame.current;
    const doc = frame.contentDocument;
    if (!doc || doc.URL !== 'about:srcdoc') return;
    // Cache the container before quoted HTML can shadow named document properties.
    this.content = doc.querySelector('.frame-content');
    if (!this.content) return;
    this.styles = doc.getElementById('email-styles');
    this.content.id = 'inbox-html-wrapper';
    this.content.classList.add(process.platform);
    for (const type of ['click', 'auxclick']) {
      doc.addEventListener(type, (event) => event.preventDefault(), true);
    }
    this.applyScheme();
    this.applyStyles();
    this.unlisten?.();
    this.unlisten = EmailFrameStylesStore.listen(this.applyStyles);
    this.updateContent();
    this.resize?.disconnect();
    this.resize = new ResizeObserver(() => {
      if (this.pendingResize) return;
      this.pendingResize = requestAnimationFrame(() => {
        this.pendingResize = 0;
        const height = this.content.getBoundingClientRect().height;
        frame.style.height = `${height}px`;
        frame.tabIndex =
          Math.ceil(height) > Math.ceil(frame.getBoundingClientRect().height) ? 0 : -1;
      });
    });
    this.resize.observe(this.content);
  };

  render() {
    return (
      <iframe
        ref={this.frame}
        className="composer-markdown-suffix"
        title={localized('Signature and quoted message')}
        tabIndex={-1}
        sandbox="allow-same-origin"
        style={{ colorScheme: this.props.colorScheme }}
        srcDoc={frameDocument}
        onLoad={this.onLoad}
      />
    );
  }
}

/**
 * On each commit, React 17 saves the selection of a focused element whose `contentEditable` is
 * 'true', and walks all of its text to do so (`getSelectionInformation` in ReactInputSelection.js).
 * In a 150 KB draft that takes about 17 ms per key. The editor keeps its own selection, so scripts
 * read another value here. The browser goes by the attribute, which stays the same.
 */
function skipReactSelectionSaving(field: HTMLElement) {
  Object.defineProperty(field, 'contentEditable', {
    get: () => (field.isContentEditable ? 'plaintext-only' : 'false'),
    set: (value: string) => field.setAttribute('contenteditable', value),
  });
}

export class ComposerEditorMarkdown extends React.Component<MarkdownEditorProps> {
  state = {
    colorScheme: AppEnv.themes.isActiveThemeDark() ? ('dark' as const) : ('light' as const),
  };
  private host = React.createRef<HTMLDivElement>();
  private editor: Editor;
  private subscriptions: { dispose(): void }[];

  focus() {
    this.editor.focus();
  }

  focusEnd() {
    this.editor.focusEnd();
  }

  componentDidMount() {
    this.editor = mount(this.host.current, {
      source: this.props.source,
      label: localized('Message body'),
      spellcheck: AppEnv.config.get('core.composing.spellcheck'),
      readOnly: this.props.readOnly,
      onChange: (markdown) => this.props.onChange(markdown),
      onFiles: (files) => {
        for (const file of files) this.props.onFileReceived(localPathForEditorFile(file));
      },
    });
    skipReactSelectionSaving(this.host.current.querySelector('[role="textbox"]'));
    this.subscriptions = [
      AppEnv.commands.add(this.host.current, {
        'core:undo': this.replayHistory('historyUndo'),
        'core:redo': this.replayHistory('historyRedo'),
      }),
      AppEnv.config.onDidChange('core.composing.spellcheck', ({ newValue }) =>
        this.editor.setSpellcheck(newValue)
      ),
      AppEnv.themes.onDidChangeActiveThemes(() =>
        this.setState({ colorScheme: AppEnv.themes.isActiveThemeDark() ? 'dark' : 'light' })
      ),
    ];
  }

  componentDidUpdate() {
    this.editor.setReadOnly(this.props.readOnly);
    this.editor.replaceDocument(this.props.source);
  }

  componentWillUnmount() {
    for (const subscription of this.subscriptions) subscription.dispose();
    this.editor.destroy();
  }

  private replayHistory = (inputType: 'historyUndo' | 'historyRedo') => (event: Event) => {
    event.stopPropagation();
    // Chromium's Edit menu cannot replay edits recorded by the source editor.
    event.target.dispatchEvent(
      new InputEvent('beforeinput', { inputType, cancelable: true, bubbles: true })
    );
  };

  render() {
    const { colorScheme } = this.state;
    const [authored, generated] = splitMarkdownBody(this.props.body);
    // DraftFactory seeds an empty rich body with a line break.
    const hasGenerated = !/^(?:\s|<br\s*\/?>)*$/i.test(generated);
    return (
      <div className="composer-editor-markdown" style={{ colorScheme }}>
        <div ref={this.host} />
        {hasGenerated && (
          <MarkdownSuffix
            html={authored ? markdownSignatureSpacing(generated) : generated}
            colorScheme={colorScheme}
          />
        )}
      </div>
    );
  }
}
