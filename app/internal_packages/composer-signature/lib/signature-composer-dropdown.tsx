import React from 'react';
import {
  localized,
  Actions,
  SignatureStore,
  DraftEditingSession,
  Account,
  ISignature,
  ISignatureSet,
  MessageWithEditorState,
} from 'mailspring-exports';
import { Menu, ButtonDropdown, SVGIcons } from 'mailspring-component-kit';

import { applySignature, currentSignatureIdSlate, currentSignatureId } from './signature-utils';
import { splitMarkdownBody } from '../../../src/components/composer-editor/markdown-body';

const MenuItem = Menu.Item;

export default class SignatureComposerDropdown extends React.Component<
  {
    draft: MessageWithEditorState;
    draftFromEmail: string;
    session: DraftEditingSession;
    accounts: Account[];
  },
  { signatures: ISignatureSet }
> {
  static displayName = 'SignatureComposerDropdown';

  static containerRequired = false;

  _staticFooterItems = [
    <div
      key="edit"
      className="item item-edit"
      onMouseDown={() => {
        Actions.switchPreferencesTab('Signatures');
        Actions.openPreferences();
      }}
    >
      <span>{localized('Edit Signatures...')}</span>
    </div>,
  ];

  unsubscribers: Array<() => void>;

  constructor(props) {
    super(props);
    this.state = this._getStateFromStores();
  }

  componentDidMount = () => {
    this.unsubscribers = [
      SignatureStore.listen(() => {
        this.setState(this._getStateFromStores());
      }),
    ];
  };

  componentDidUpdate(previousProps: { draftFromEmail: string }) {
    if (previousProps.draftFromEmail !== this.props.draftFromEmail) {
      const nextDefaultSignature = SignatureStore.signatureForEmail(this.props.draftFromEmail);
      window.requestAnimationFrame(() => {
        this._onChangeSignature(nextDefaultSignature);
      });
    }
  }

  componentWillUnmount() {
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
  }

  _getStateFromStores() {
    return {
      signatures: SignatureStore.getSignatures(),
    };
  }

  _onChangeSignature = (sig: ISignature | null) => {
    const { draft, session } = this.props;
    if (typeof session.markdownSource === 'string') {
      const [authored, generated] = splitMarkdownBody(session.draft().body);
      session.setMarkdownSource(session.markdownSource, authored + applySignature(generated, sig));
      return;
    }
    session.changes.add({ body: applySignature(draft.body, sig) });
  };

  _renderSignatures() {
    // note: these are using onMouseDown to avoid clearing focus in the composer (I think)
    let currentId: string;
    if (typeof this.props.session.markdownSource === 'string') {
      const [, generated] = splitMarkdownBody(this.props.draft.body);
      currentId = currentSignatureId(generated);
    } else if (AppEnv.inSpecMode()) {
      currentId = currentSignatureId(this.props.draft.body);
    } else {
      currentId = currentSignatureIdSlate(this.props.draft.bodyEditorState);
    }

    return (
      <Menu
        headerComponents={[
          <MenuItem
            key={'none'}
            onMouseDown={() => this._onChangeSignature(null)}
            checked={!currentId}
            content={localized('No signature')}
          />,
        ]}
        footerComponents={this._staticFooterItems}
        items={Object.values(this.state.signatures)}
        itemKey={(sig) => sig.id}
        itemChecked={(sig) => currentId === sig.id}
        itemContent={(sig) => <span className={`signature-title-${sig.title}`}>{sig.title}</span>}
        onSelect={this._onChangeSignature}
      />
    );
  }

  render() {
    if (this.props.draft.plaintext) {
      return <span />;
    }
    return (
      <div className="signature-button-dropdown">
        <ButtonDropdown
          bordered={false}
          primaryItem={<SVGIcons.Signature />}
          menu={this._renderSignatures()}
        />
      </div>
    );
  }
}
