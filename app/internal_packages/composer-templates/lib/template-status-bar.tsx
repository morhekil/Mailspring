import React from 'react';
import { localized, DraftEditingSession, MessageWithEditorState } from 'mailspring-exports';

class TemplateStatusBar extends React.Component<{
  draft: MessageWithEditorState;
  session: DraftEditingSession;
}> {
  static displayName = 'TemplateStatusBar';

  static containerStyles = {
    textAlign: 'center',
    width: 580,
    margin: 'auto',
  };

  // Template blanks exist only in the rich text editor. Without one mounted, each body
  // change discards the editor state, so reading it here would re-parse the whole body,
  // quoted message included, on every keystroke.
  _usingTemplate(draft: MessageWithEditorState) {
    return (
      draft &&
      !draft.plaintext &&
      this.props.session.markdownSource === null &&
      draft.bodyEditorState &&
      draft.bodyEditorState.document.getInlinesByType('templatevar').size > 0
    );
  }

  render() {
    if (!this._usingTemplate(this.props.draft)) {
      return <div />;
    }
    return (
      <div className="template-status-bar">
        {localized(
          'Press "tab" to quickly move between the blanks - highlighting will not be visible to recipients.'
        )}
      </div>
    );
  }
}

export default TemplateStatusBar;
