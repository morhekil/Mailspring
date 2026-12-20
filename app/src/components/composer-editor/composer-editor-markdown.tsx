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
        <button
          ref={this.toggle}
          type="button"
          tabIndex={0}
          className="btn"
          aria-pressed={preview}
          onClick={() => this.setState({ preview: !preview }, () => this.focus())}
        >
          {localized('Preview')}
        </button>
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
      </div>
    );
  }
}
