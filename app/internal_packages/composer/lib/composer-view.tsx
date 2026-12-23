import React from 'react';
import ReactDOM from 'react-dom';
import {
  localized,
  Utils,
  Actions,
  DraftStore,
  AttachmentStore,
  DraftEditingSession,
  MessageWithEditorState,
  DragDropTypes,
  EmlUtils,
  File,
} from 'mailspring-exports';
import { webUtils } from 'electron';
import {
  DropZone,
  RetinaImg,
  ScrollRegion,
  TabGroupRegion,
  KeyCommandsRegion,
  InjectedComponentSet,
  ComposerEditor,
  ComposerEditorPlaintext,
  ComposerSupport,
  RovingTabIndexToolbar,
} from 'mailspring-component-kit';
import { ComposerHeader } from './composer-header';
import { SendActionButton } from './send-action-button';
import { ActionBarPlugins } from './action-bar-plugins';
import { AttachmentsArea } from './attachments-area';
import { QuotedTextControl } from './quoted-text-control';
import Fields from './fields';
import { ComposerEditorMarkdown } from '../../../src/components/composer-editor/composer-editor-markdown';
import type { MarkdownDocument } from '../../../../markdown-editor/parser.ts';

const { hasBlockquote, hasNonTrailingBlockquote, hideQuotedTextByDefault } =
  ComposerSupport.BaseBlockPlugins;

function quoteState(draft: MessageWithEditorState, markdownSource: string | null) {
  return {
    quotedTextPresent: markdownSource === null && hasBlockquote(draft.bodyEditorState),
    quotedTextHidden: markdownSource === null && hideQuotedTextByDefault(draft),
  };
}

function canStartMarkdown(draft: MessageWithEditorState) {
  if (draft.plaintext) return draft.body.length === 0;

  const fragment = document.createElement('template');
  fragment.innerHTML = draft.body;
  for (const element of Array.from(fragment.content.children)) {
    if (element.matches('signature[id], .gmail_quote, .gmail_quote_attribution')) element.remove();
  }
  return (
    !fragment.content.textContent.trim() &&
    !fragment.content.querySelector(':not(div, p, span, br)')
  );
}

interface ComposerViewProps {
  draft: MessageWithEditorState;
  session: DraftEditingSession;
  className?: string;
  mode?: 'inline';
}
interface ComposerViewState {
  quotedTextHidden: boolean;
  quotedTextPresent: boolean;
  isDropping: boolean;
  attachingThreadCount: number;
  preparingToSend: boolean;
  sending: boolean;
}
// The ComposerView is a unique React component because it (currently) is a
// singleton. Normally, the React way to do things would be to re-render the
// Composer with new props.
export default class ComposerView extends React.Component<ComposerViewProps, ComposerViewState> {
  static displayName = 'ComposerView';

  _mounted = false;
  _mouseDownTarget: HTMLElement = null;
  _unlistenDraftStore: () => void = null;

  dropzone = React.createRef<DropZone>();
  sendButton = React.createRef<SendActionButton>();
  focusContainer = React.createRef<KeyCommandsRegion & HTMLDivElement>();
  editor: React.RefObject<ComposerEditorPlaintext> | React.RefObject<ComposerEditor> =
    React.createRef<any>();
  markdownEditor = React.createRef<ComposerEditorMarkdown>();
  private focusAfterFormatChange = false;
  header = React.createRef<ComposerHeader>();

  _keymapHandlers = {
    'composer:send-message': () => this.sendButton.current.primarySend(),
    'composer:show-and-focus-bcc': () => this.header.current.showAndFocusField(Fields.Bcc),
    'composer:show-and-focus-cc': () => this.header.current.showAndFocusField(Fields.Cc),
    'composer:focus-to': () => this.header.current.showAndFocusField(Fields.To),
    'composer:show-and-focus-from': () => {},
    'composer:select-attachment': () => this._onSelectAttachment(),
    'composer:delete-empty-draft': (e: Event) => {
      this.props.draft.pristine && this._onDestroyDraft();
      e.preventDefault();
    },
  };

  constructor(props) {
    super(props);

    const draft = props.session.draft();

    this.state = {
      isDropping: false,
      attachingThreadCount: 0,
      ...quoteState(draft, props.session.markdownSource),
      ...this._sendStateFromStore(),
    };
  }

  componentDidMount() {
    const { date, files } = this.props.draft;

    this._mounted = true;
    this._unlistenDraftStore = DraftStore.listen(this._onDraftStoreChanged);

    files.forEach((file) => {
      if (Utils.shouldDisplayAsImage(file)) {
        Actions.fetchFile(file);
      }
    });

    // Note: the way this is implemented, `date` updates each time the draft is saved,
    // so this will autoselect the draft if it has been edited or created in the last 3s.
    const isBrandNew = Date.now() - (date instanceof Date ? date.getTime() : Number(date)) < 3000;
    // The conversation reveals inline replies after their local save.
    if (isBrandNew && !this._isInlineReply()) {
      const el = ReactDOM.findDOMNode(this) as HTMLElement;
      window.requestAnimationFrame(() => {
        el.scrollIntoView(false);
        this.focus();
      });
    }
  }

  componentDidUpdate() {
    const { draft, session } = this.props;

    if (this.focusAfterFormatChange) {
      this.focusAfterFormatChange = false;
      (this.markdownEditor.current || this.editor.current)?.focus();
    }

    // If the user has added an inline blockquote, show all the quoted text
    // note: this is necessary because it's hidden with CSS that can't be
    // made more specific.
    if (
      session.markdownSource === null &&
      this.state.quotedTextHidden &&
      hasNonTrailingBlockquote(draft.bodyEditorState)
    ) {
      this.setState({ quotedTextHidden: false });
    }
  }

  componentWillUnmount() {
    this._mounted = false;
    this._unlistenDraftStore();
  }

  _sendStateFromStore() {
    const { headerMessageId } = this.props.session;
    return {
      preparingToSend: DraftStore.isAwaitingAddsToSend(headerMessageId),
      sending: DraftStore.isSendingDraft(headerMessageId),
    };
  }

  _onDraftStoreChanged = (change?: { headerMessageId?: string }) => {
    if (change && change.headerMessageId === this.props.session.headerMessageId) {
      this.setState(this._sendStateFromStore());
    }
  };

  _sendHasStarted() {
    const { preparingToSend, sending } = this._sendStateFromStore();
    return preparingToSend || sending;
  }

  _isInlineReply() {
    return this.props.mode === 'inline' && !!this.props.draft.replyToHeaderMessageId;
  }

  focus() {
    const editor = this.markdownEditor.current || this.editor.current;
    if (!this._mounted || !this.header.current || !editor) return;

    const node = ReactDOM.findDOMNode(this.focusContainer.current) as HTMLElement;
    if (this._isInlineReply()) node.scrollIntoView({ block: 'start' });
    // Keep the caret where it is if the user is already editing this draft.
    if (node.contains(document.activeElement)) {
      return;
    }

    if (this.props.draft.to.length === 0 || this.props.draft.subject.length === 0) {
      this.header.current.focus();
    } else {
      editor.focus();
    }
  }

  _onToggleMarkdown = () => {
    const { session } = this.props;
    if (this._sendHasStarted()) return;
    const draft = session.draft();
    if (
      session.markdownSource === null ? !canStartMarkdown(draft) : session.markdownSource !== ''
    ) {
      return;
    }
    this.focusAfterFormatChange = true;
    session.setMountedEditor(null);
    const source = session.markdownSource === null ? '' : null;
    session.setMarkdownSource(source, draft.body);
    this.setState(quoteState(draft, source));
  };

  _onChangeMarkdown = (markdown: MarkdownDocument) => {
    const { session } = this.props;
    if (this._sendHasStarted() || session.markdownSource === null) return;
    session.setMarkdownDocument(markdown);
  };

  _renderFormatButton() {
    const { draft, session } = this.props;
    const markdown = session.markdownSource !== null;
    const canChangeFormat = markdown ? session.markdownSource === '' : canStartMarkdown(draft);
    if (!canChangeFormat) return null;
    const label = markdown ? localized('Use Rich Text') : localized('Use Markdown');
    return (
      <button
        type="button"
        tabIndex={-1}
        className={`btn btn-toolbar btn-format ${markdown ? 'btn-enabled' : ''}`}
        style={{ order: 0 }}
        title={label}
        aria-label={label}
        disabled={this.state.preparingToSend || this.state.sending}
        onClick={this._onToggleMarkdown}
      >
        <MarkdownMark />
      </button>
    );
  }

  _renderContent() {
    const restrictWidth = AppEnv.config.get('core.reading.restrictMaxWidth');
    const { quotedTextHidden, quotedTextPresent, preparingToSend, sending } = this.state;
    const { draft, session } = this.props;
    const locked = preparingToSend || sending;
    const markdown = session.markdownSource !== null;

    return (
      <div className={`composer-centered ${restrictWidth && 'restrict-width'}`}>
        <ComposerHeader ref={this.header} draft={draft} session={session} />
        <div
          className="compose-body"
          onDropCapture={this._onDropCaptureComposerBody}
          onMouseUp={this._onMouseUpComposerBody}
          onMouseDown={this._onMouseDownComposerBody}
        >
          <div className="composer-body-wrap">
            {markdown ? (
              <ComposerEditorMarkdown
                ref={this.markdownEditor}
                source={session.markdownSource}
                bodyParts={session.markdownBodyParts()}
                readOnly={locked}
                onFileReceived={this._onFileReceived}
                onChange={this._onChangeMarkdown}
              />
            ) : draft.plaintext ? (
              <ComposerEditorPlaintext
                ref={this.editor as React.RefObject<ComposerEditorPlaintext>}
                value={draft.body}
                readOnly={locked}
                propsForPlugins={{ draft, session }}
                onFileReceived={this._onFileReceived}
                onDrop={(e) => this.dropzone.current._onDrop(e as React.DragEvent<HTMLDivElement>)}
                onChange={(body) => {
                  session.changes.add({ body });
                }}
              />
            ) : (
              <>
                <ComposerEditor
                  ref={this.editor as React.RefObject<ComposerEditor>}
                  value={draft.bodyEditorState}
                  locked={locked}
                  className={quotedTextHidden && 'hiding-quoted-text'}
                  propsForPlugins={{ draft, session }}
                  onFileReceived={this._onFileReceived}
                  onUpdatedSlateEditor={(editor) => session.setMountedEditor(editor)}
                  onDrop={(e) =>
                    this.dropzone.current._onDrop(e as React.DragEvent<HTMLDivElement>)
                  }
                  onChange={(change) => {
                    if (session.markdownSource !== null) return;
                    session.setEditorValue(change.value);
                  }}
                />
                <QuotedTextControl
                  quotedTextHidden={quotedTextHidden}
                  quotedTextPresent={quotedTextPresent}
                  onUnhide={() => this.setState({ quotedTextHidden: false })}
                  onRemove={() => {
                    this.setState({ quotedTextHidden: false }, () =>
                      this.editor.current.removeQuotedText()
                    );
                  }}
                />
              </>
            )}

            <AttachmentsArea draft={draft} attaching={this.state.attachingThreadCount > 0} />
          </div>
          <div className="composer-footer-region">
            <InjectedComponentSet
              deferred
              direction="column"
              matching={{ role: 'Composer:Footer' }}
              exposedProps={{
                draft: draft,
                threadId: draft.threadId,
                headerMessageId: draft.headerMessageId,
                session: session,
              }}
            />
          </div>
        </div>
      </div>
    );
  }

  // This lets us click outside of the `contenteditable`'s `contentBody`
  // and simulate what happens when you click beneath the text *in* the
  // contentEditable.

  // Unfortunately, we need to manually keep track of the "click" in
  // separate mouseDown, mouseUp events because we need to ensure that the
  // start and end target are both not in the contenteditable. This ensures
  // that this behavior doesn't interfear with a click and drag selection.
  _onMouseDownComposerBody = (event: React.MouseEvent<HTMLDivElement>) => {
    const editor = this.markdownEditor.current || this.editor.current;
    if (!editor || ReactDOM.findDOMNode(editor).contains(event.target as Node)) {
      this._mouseDownTarget = null;
    } else {
      this._mouseDownTarget = event.target as HTMLElement;
    }
  };

  _inFooterRegion(el: HTMLElement) {
    return el.closest && el.closest('.composer-footer-region');
  }

  _onMouseUpComposerBody = (event: React.MouseEvent<HTMLDivElement>) => {
    const target = this._mouseDownTarget;
    this._mouseDownTarget = null;
    if (event.target !== target || this._sendHasStarted() || this._inFooterRegion(target)) return;

    if (this.markdownEditor.current) {
      if (target.matches('.compose-body, .composer-body-wrap'))
        this.markdownEditor.current.focusEnd();
      return;
    }

    const editor = this.editor.current;
    if (!editor) return;
    const bodyRect = (ReactDOM.findDOMNode(editor) as HTMLElement).getBoundingClientRect();
    if (event.pageY < bodyRect.top) {
      editor.focus();
    } else if (this.state.quotedTextHidden) {
      editor.focusEndReplyText();
    } else {
      editor.focusEndAbsolute();
    }
  };

  _onDropCaptureComposerBody = (event: React.DragEvent<HTMLDivElement>) => {
    if (!this.markdownEditor.current || !this._shouldAcceptDrop(event)) return;
    // The attachment zone owns file and thread drops before the editor sees their text payload.
    this.dropzone.current._onDrop(event);
  };

  _shouldAcceptDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (this._sendHasStarted()) {
      return false;
    }

    // If the drag was initiated within Slate, let Slate handle it by falling through
    // and not preventing default. Slate can drag-drop image (void) nodes on it's own.
    if (event.dataTransfer.types.includes('application/x-slate-fragment')) {
      return false;
    }

    // Ensure that you can't pick up a file and drop it on the same draft
    const nonNativeFilePath = this._nonNativeFilePathForDrop(event);
    const hasNativeFile = event.dataTransfer.types.includes('Files');
    const hasNonNativeFilePath = nonNativeFilePath !== null;

    return hasNativeFile || hasNonNativeFilePath || this._hasThreadsForDrop(event);
  };

  _hasThreadsForDrop = (event: React.DragEvent<HTMLDivElement>) => {
    return event.dataTransfer.types.includes(DragDropTypes.ThreadsDragType);
  };

  _nonNativeFilePathForDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.types.includes('text/mailspring-file-url')) {
      const downloadURL = event.dataTransfer.getData('text/mailspring-file-url');
      const downloadFilePath = downloadURL.split('file://')[1];
      if (downloadFilePath) {
        return downloadFilePath;
      }
    }

    // Accept drops of images from within the app
    if (event.dataTransfer.types.includes('text/uri-list')) {
      const uri = event.dataTransfer.getData('text/uri-list');
      if (uri.indexOf('file://') === 0) {
        return decodeURI(uri.split('file://')[1]);
      }
    }
    return null;
  };

  _onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    // Accept drops of real files from other applications
    for (const file of Array.from(event.dataTransfer.files)) {
      this._onFileReceived(webUtils.getPathForFile(file));
      event.preventDefault();
    }

    // Accept drops from attachment components / images within the app
    const uri = this._nonNativeFilePathForDrop(event);
    if (uri) {
      this._onFileReceived(uri);
      event.preventDefault();
    }

    // dataTransfer is only valid for the duration of this handler, so read the
    // payload now and hand the ids off to an async worker.
    if (this._hasThreadsForDrop(event)) {
      this._onThreadsReceived(event.dataTransfer.getData(DragDropTypes.ThreadsDragType));
      event.preventDefault();
    }
  };

  _onThreadsReceived = async (json: string) => {
    let threadIds: string[] = [];
    try {
      threadIds = JSON.parse(json).threadIds || [];
    } catch (err) {
      return;
    }
    if (!threadIds.length) {
      return;
    }

    // Fetching the raw message from the sync engine is a remote round trip, so
    // show a placeholder in the attachments area until the files land.
    const dropCount = threadIds.length;
    this.setState((state) => ({ attachingThreadCount: state.attachingThreadCount + dropCount }));

    let staged: Array<{ filePath: string }> = [];
    let unavailableThreadIds: string[] = [];
    try {
      ({ staged, unavailableThreadIds } = await EmlUtils.stageThreadsAsEml(threadIds));
    } catch (err) {
      AppEnv.reportError(err);
    } finally {
      if (this._mounted) {
        this.setState((state) => ({
          attachingThreadCount: state.attachingThreadCount - dropCount,
        }));
      }
    }

    if (!this._mounted) {
      return;
    }
    for (const { filePath } of staged) {
      Actions.addAttachment({
        filePath,
        headerMessageId: this.props.draft.headerMessageId,
        // The attachment store copies the file into its own directory before
        // this fires, so the staged copy is free to go.
        onCreated: () => EmlUtils.discardStagedEml(filePath),
      });
    }

    // A thread with nothing exportable in it and a fetch that failed are
    // different problems, and only the second one is worth retrying.
    const problems = [];
    if (unavailableThreadIds.length) {
      problems.push(
        localized('One or more of the conversations have no message that can be attached.')
      );
    }
    if (staged.length < threadIds.length - unavailableThreadIds.length) {
      problems.push(
        localized('One or more of the original messages could not be downloaded. Please try again.')
      );
    }
    if (problems.length) {
      AppEnv.showErrorDialog(problems.join('\n\n'));
    }
  };

  _onFileReceived = (filePath: string | Promise<string>) => {
    if (this._sendHasStarted()) {
      return;
    }
    // called from onDrop and onFilePaste - assume images should be inline
    Actions.addAttachment({
      filePath: filePath,
      headerMessageId: this.props.draft.headerMessageId,
      onCreated: (file: File) => {
        if (!this._mounted) return;
        if (this.props.draft.plaintext || this.props.session.markdownSource !== null) return;

        if (Utils.shouldDisplayAsImage(file)) {
          const { draft, session } = this.props;
          const match = draft.files.find((f) => f.id === file.id);
          if (!match) {
            return;
          }
          match.contentId = Utils.generateContentId();
          session.changes.add({
            files: [...draft.files],
          });

          this.editor.current.insertInlineAttachment(file);
        }
      },
    });
  };

  _isValidDraft = (
    options: { forceRecipientWarnings?: boolean; forceMiscWarnings?: boolean } = {}
  ) => {
    // We need to check the `DraftStore` because the `DraftStore` is
    // immediately and synchronously updated as soon as this function
    // fires. Since `setState` is asynchronous, if we used that as our only
    // check, then we might get a false reading.
    if (this._sendHasStarted()) {
      return false;
    }

    const dialog = require('@electron/remote').dialog;
    const { session } = this.props;
    const { recipientErrors, recipientWarnings } = session.validateDraftRecipients();
    const { miscErrors, miscWarnings } = session.validateDraftForSending();

    // Display errors
    if (recipientErrors.length > 0) {
      dialog.showMessageBox({
        type: 'warning',
        buttons: [localized('Edit Message'), localized('Cancel')],
        message: localized('Cannot send message'),
        detail: recipientErrors[0],
      });
      return false;
    }
    if (miscErrors.length > 0) {
      dialog.showMessageBox({
        type: 'warning',
        buttons: [localized('Edit Message'), localized('Cancel')],
        message: localized('Cannot send message'),
        detail: miscErrors[0],
      });
      return false;
    }

    // Display warnings
    if (recipientWarnings.length > 0 && !options.forceRecipientWarnings) {
      const response = dialog.showMessageBoxSync({
        type: 'warning',
        buttons: [
          localized('Send Anyway'),
          localized('Send & Ignore Warnings For This Email'),
          localized('Cancel'),
        ],
        message: localized('Are you sure?'),
        detail: recipientWarnings.join('. '),
      });
      if (response === 0) {
        // response is button array index
        return this._isValidDraft({
          forceRecipientWarnings: true,
          forceMiscWarnings: options.forceMiscWarnings,
        });
      } else if (response === 1) {
        // Send & Ignore Future Warnings for Recipient Email
        session.addRecipientsToWarningBlacklist();
        return this._isValidDraft({
          forceRecipientWarnings: true,
          forceMiscWarnings: options.forceMiscWarnings,
        });
      }
      return false;
    }
    if (miscWarnings.length > 0 && !options.forceMiscWarnings) {
      const response = dialog.showMessageBoxSync({
        type: 'warning',
        buttons: [localized('Send Anyway'), localized('Cancel')],
        message: localized('Are you sure?'),
        detail: miscWarnings.join('. '),
      });
      if (response === 0) {
        // response is button array index
        return this._isValidDraft({
          forceRecipientWarnings: options.forceRecipientWarnings,
          forceMiscWarnings: true,
        });
      }
      return false;
    }

    return true;
  };

  _onDestroyDraft = () => {
    Actions.destroyDraft(this.props.draft);
  };

  _onSelectAttachment = () => {
    if (this._sendHasStarted()) {
      return;
    }
    Actions.selectAttachment({ headerMessageId: this.props.draft.headerMessageId });
  };

  render() {
    return (
      <div className={this.props.className}>
        <KeyCommandsRegion
          localHandlers={this._keymapHandlers}
          className={'message-item-white-wrap composer-outer-wrap'}
          ref={this.focusContainer}
          tabIndex={-1}
        >
          <TabGroupRegion className="composer-inner-wrap">
            <DropZone
              ref={this.dropzone}
              className="composer-inner-wrap"
              shouldAcceptDrop={this._shouldAcceptDrop}
              onDragStateChange={({ isDropping }) => this.setState({ isDropping })}
              onDrop={this._onDrop}
            >
              <DropToAttachCover visible={this.state.isDropping} />

              <div className="composer-content-wrap">
                {AppEnv.isComposerWindow() ? (
                  <ScrollRegion className="compose-body-scroll">
                    {this._renderContent()}
                  </ScrollRegion>
                ) : (
                  this._renderContent()
                )}
              </div>

              <div className="composer-action-bar-workspace-wrap">
                <InjectedComponentSet
                  deferred
                  matching={{ role: 'Composer:ActionBarWorkspace' }}
                  exposedProps={{
                    draft: this.props.draft,
                    threadId: this.props.draft.threadId,
                    headerMessageId: this.props.draft.headerMessageId,
                    session: this.props.session,
                  }}
                />
              </div>

              <footer className="composer-action-bar-wrap" data-tooltips-anchor>
                <div className="tooltips-container" />
                <RovingTabIndexToolbar
                  label={localized('Composer Actions')}
                  className="composer-action-bar-content"
                >
                  <ActionBarPlugins
                    draft={this.props.draft}
                    session={this.props.session}
                    isValidDraft={this._isValidDraft}
                  />
                  <DeleteButton onClick={this._onDestroyDraft} />
                  <AttachFileButton
                    disabled={this.state.preparingToSend || this.state.sending}
                    onClick={this._onSelectAttachment}
                  />
                  {this._renderFormatButton()}

                  <div style={{ order: 0, flex: 1 }} />

                  <SendActionButton
                    tabIndex={-1}
                    ref={this.sendButton}
                    style={{ order: -100 }}
                    draft={this.props.draft}
                    attaching={
                      this.state.preparingToSend &&
                      AttachmentStore.hasPendingAdds(this.props.session.headerMessageId)
                    }
                    isValidDraft={this._isValidDraft}
                  />
                </RovingTabIndexToolbar>
              </footer>
            </DropZone>
          </TabGroupRegion>
        </KeyCommandsRegion>
      </div>
    );
  }
}

const DropToAttachCover = (props: { visible: boolean }) => (
  <div className="composer-drop-cover" style={{ display: props.visible ? 'block' : 'none' }}>
    <div className="centered">
      <RetinaImg name="composer-drop-to-attach.png" mode={RetinaImg.Mode.ContentIsMask} />
      {localized(`Drop to Attach`)}
    </div>
  </div>
);

// The Markdown mark by Dustin Curtis (CC0), https://github.com/dcurtis/markdown-mark
const MarkdownMark = () => (
  <svg width="21" height="13" viewBox="0 0 208 128" fill="currentColor" aria-hidden="true">
    <path d="M15 10a5 5 0 0 0-5 5v98a5 5 0 0 0 5 5h178a5 5 0 0 0 5-5V15a5 5 0 0 0-5-5zM0 15A15 15 0 0 1 15 0h178a15 15 0 0 1 15 15v98a15 15 0 0 1-15 15H15A15 15 0 0 1 0 113z" />
    <path d="M30 98V30h20l20 25 20-25h20v68H90V59L70 84 50 59v39zm125 0l-30-33h20V30h20v35h20z" />
  </svg>
);

const AttachFileButton = (props: { disabled: boolean; onClick: () => void }) => (
  <button
    tabIndex={-1}
    disabled={props.disabled}
    className="btn btn-toolbar btn-attach"
    style={{ order: 0 }}
    title={localized('Attach File')}
    onClick={props.onClick}
  >
    <RetinaImg name="icon-composer-attachment.png" mode={RetinaImg.Mode.ContentIsMask} />
  </button>
);

const DeleteButton = (props: { onClick: () => void }) => (
  <button
    tabIndex={-1}
    className="btn btn-toolbar btn-trash"
    style={{ order: 100 }}
    title={localized('Delete Draft')}
    onClick={props.onClick}
  >
    <RetinaImg name="icon-composer-trash.png" mode={RetinaImg.Mode.ContentIsMask} />
  </button>
);
// Note: tabIndex={-1} on individual buttons is intentional - the RovingTabIndexToolbar
// wrapper manages which button has tabIndex={0} at any given time.
