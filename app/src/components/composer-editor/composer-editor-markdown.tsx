import React from 'react';
import { localized } from 'mailspring-exports';
import { handleFilePasted, shouldAttachPastedFile } from './composer-editor';
import { splitMarkdownBody } from './markdown-body';

interface MarkdownEditorProps {
  source: string;
  body: string;
  readOnly: boolean;
  onChange: (source: string) => void;
  onFileReceived: (path: string | Promise<string>) => void;
}

// Keep signature and quoted email HTML inside an isolated document. The frame runs no
// script (sandbox without allow-scripts, plus the CSP); the composer patches the two
// containers from outside, so the quoted message is parsed and laid out once.
const previewDocument = `<!doctype html><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">
  <style>
    :root { color-scheme: light dark; font: 14px system-ui; overflow-wrap: anywhere; }
    img, table { max-width: 100%; }
    pre { white-space: pre-wrap; }
    blockquote { margin-inline: 0; padding-inline-start: 1em; border-inline-start: 2px solid GrayText; }
  </style><div id="authored"></div><div id="generated"></div>`;

export class ComposerEditorMarkdown extends React.Component<MarkdownEditorProps> {
  state = { preview: !!AppEnv.config.get('core.composing.markdownPreview') };
  source = React.createRef<HTMLTextAreaElement>();
  frame = React.createRef<HTMLIFrameElement>();
  private pendingPreview = 0;
  private authoredEl: HTMLElement = null;
  private generatedEl: HTMLElement = null;
  private previewScroller: Element = null;
  private shown = ['', ''];
  private followedRatio = -1;

  focus() {
    this.source.current?.focus();
  }

  componentDidUpdate() {
    this.schedulePreview();
  }

  componentWillUnmount() {
    cancelAnimationFrame(this.pendingPreview);
  }

  // Coalesced, and runs after the keystroke's frame has painted so that preview layout
  // stays out of key-to-paint time.
  private schedulePreview = () => {
    if (this.pendingPreview || !this.state.preview) return;
    this.pendingPreview = requestAnimationFrame(() => {
      setTimeout(() => {
        this.pendingPreview = 0;
        this.updatePreview();
      });
    });
  };

  private onPreviewLoad = () => {
    const frame = this.frame.current;
    const doc = frame.contentDocument;
    // Looked up once, while the document holds nothing else: quoted HTML such as
    // <img name="getElementById"> shadows these properties on the document afterwards.
    this.authoredEl = doc.getElementById('authored');
    this.generatedEl = doc.getElementById('generated');
    this.previewScroller = doc.scrollingElement;
    // A followed link would replace the preview document with the linked page.
    doc.addEventListener('click', (event) => event.preventDefault());
    // Follow the theme rather than the OS, on both sides so the frame stays transparent;
    // !important outranks a color-scheme declared by quoted mail. Read once per load.
    const scheme = AppEnv.themes.isActiveThemeDark() ? 'dark' : 'light';
    frame.style.colorScheme = scheme;
    doc.documentElement.style.setProperty('color-scheme', scheme, 'important');
    this.shown = ['', ''];
    this.updatePreview();
  };

  private updatePreview() {
    const { authoredEl, previewScroller } = this;
    const frame = this.frame.current;
    if (!frame || authoredEl?.ownerDocument !== frame.contentDocument) return;

    const [authored, generated] = splitMarkdownBody(this.props.body);
    const authoredChanged = authored !== this.shown[0];
    // Ceiling: the whole authored subtree is re-parsed per update, so continuous typing
    // waits on an update that outlasts a frame.
    if (authoredChanged) authoredEl.innerHTML = authored;
    if (generated !== this.shown[1]) this.generatedEl.innerHTML = generated;
    this.shown = [authored, generated];

    // Follow the writer: the source's scroll ratio maps onto the authored part only, so
    // the end of the source shows the end of the rendered text and not the quote below it.
    // Other re-renders leave the preview where the reader scrolled it.
    const source = this.source.current;
    const sourceRange = source.scrollHeight - source.clientHeight;
    if (sourceRange <= 0) return;
    const ratio = source.scrollTop / sourceRange;
    if (!authoredChanged && ratio === this.followedRatio) return;
    this.followedRatio = ratio;
    const authoredBottom = authoredEl.offsetTop + authoredEl.offsetHeight;
    previewScroller.scrollTop = ratio * Math.max(0, authoredBottom - previewScroller.clientHeight);
  }

  private togglePreview = () => {
    const preview = !this.state.preview;
    AppEnv.config.set('core.composing.markdownPreview', preview);
    this.setState({ preview });
  };

  render() {
    const { preview } = this.state;
    const { source, readOnly, onChange, onFileReceived } = this.props;
    return (
      <div className="composer-editor-markdown">
        <textarea
          ref={this.source}
          aria-label={localized('Markdown source')}
          rows={8}
          tabIndex={0}
          value={source}
          readOnly={readOnly}
          spellCheck={AppEnv.config.get('core.composing.spellcheck')}
          onChange={(event) => onChange(event.currentTarget.value)}
          onScroll={this.schedulePreview}
          onPaste={(event) => {
            if (readOnly) return;
            if (
              shouldAttachPastedFile(event.clipboardData) &&
              handleFilePasted(event.nativeEvent, onFileReceived)
            ) {
              event.preventDefault();
            }
          }}
        />
        {/* CSS places the strip last. The preview is out of the Tab order, links included. */}
        <div className="composer-editor-markdown-toolbar">
          <button
            type="button"
            tabIndex={0}
            aria-pressed={preview}
            // A mouse click leaves focus, and the cursor, in the source.
            onMouseDown={(event) => event.preventDefault()}
            onClick={this.togglePreview}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            {localized('Preview')}
          </button>
        </div>
        {preview && (
          <iframe
            ref={this.frame}
            title={localized('Markdown preview')}
            tabIndex={-1}
            sandbox="allow-same-origin"
            srcDoc={previewDocument}
            onLoad={this.onPreviewLoad}
          />
        )}
      </div>
    );
  }
}
