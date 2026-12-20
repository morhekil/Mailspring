import React from 'react';
import { localized } from 'mailspring-exports';
import { handleFilePasted, shouldAttachPastedFile } from './composer-editor';

interface MarkdownEditorProps {
  source: string;
  body: string;
  readOnly: boolean;
  onChange: (source: string) => void;
  onFileReceived: (path: string | Promise<string>) => void;
}

// Keep signature and quoted email HTML inside an isolated document.
const previewHead = `<!doctype html><meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">
  <style>
    :root { color-scheme: light dark; font: 14px system-ui; overflow-wrap: anywhere; }
    img, table { max-width: 100%; }
    pre { white-space: pre-wrap; }
    blockquote { margin-inline: 0; padding-inline-start: 1em; border-inline-start: 2px solid GrayText; }
  </style>`;

export class ComposerEditorMarkdown extends React.Component<MarkdownEditorProps> {
  state = { preview: false };
  source = React.createRef<HTMLTextAreaElement>();
  toggle = React.createRef<HTMLButtonElement>();

  focus() {
    if (this.state.preview) this.toggle.current?.focus();
    else this.source.current?.focus();
  }

  render() {
    const { preview } = this.state;
    const { body, source, readOnly, onChange, onFileReceived } = this.props;
    return (
      <div className="composer-editor-markdown">
        <textarea
          ref={this.source}
          aria-label={localized('Markdown source')}
          rows={8}
          hidden={preview}
          tabIndex={preview ? -1 : 0}
          value={source}
          readOnly={readOnly}
          spellCheck={AppEnv.config.get('core.composing.spellcheck')}
          onChange={(event) => onChange(event.currentTarget.value)}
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
        {preview && (
          <iframe
            title={localized('Markdown preview')}
            tabIndex={0}
            sandbox=""
            srcDoc={previewHead + body}
          />
        )}
        <div className="composer-editor-markdown-toolbar">
          <button
            ref={this.toggle}
            type="button"
            tabIndex={0}
            aria-pressed={preview}
            onClick={() => this.setState({ preview: !preview }, () => this.focus())}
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
      </div>
    );
  }
}
