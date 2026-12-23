/* eslint global-require: 0 */
import { AccountStore } from '../stores/account-store';
import DatabaseStore from '../stores/database-store';
import CategoryStore from '../stores/category-store';
import { Folder } from '../models/folder';
import { Label } from '../models/label';
import { ChangeFolderTask } from './change-folder-task';
import { ChangeLabelsTask } from './change-labels-task';
import { Task } from './task';
import * as Actions from '../actions';
import * as Attributes from '../attributes';
import { Message } from '../models/message';
import SoundRegistry from '../../registries/sound-registry';
import { Composer as ComposerExtensionRegistry } from '../../registries/extension-registry';
import { LocalizedErrorStrings } from '../../mailsync-process';
import { localized } from '../../intl';
import { AttributeValues } from '../models/model';
import { Contact } from '../models/contact';
import {
  markdownSignatureSpacing,
  splitMarkdownBody,
} from '../../components/composer-editor/markdown-body';
import { ZERO_WIDTH_SPACE } from '../../components/composer-editor/plaintext';

const REDIRECT_SOURCE = 'redirect';

function applyExtensionTransforms(draft: Message, recipient: Contact) {
  // Note / todo: This code assumes that:
  // - any changes made to the draft (eg: metadata) should be saved.
  // - any changes made to a HTML body will be made to draftBodyRootNode NOT to the draft.body
  // - any changes made to a plaintext body will be made to draft.body.

  const before = draft.body;
  const extensions = ComposerExtensionRegistry.extensions().filter(
    (ext) => !!ext.applyTransformsForSending
  );

  if (draft.plaintext) {
    for (const ext of extensions) {
      ext.applyTransformsForSending({ draft, recipient });
    }
    const after = draft.body;
    draft.body = before;
    return after;
  } else {
    // An inert document, so images in the body aren't fetched while it is transformed
    const draftBodyRootNode = document.implementation.createHTMLDocument('').createElement('root');
    draftBodyRootNode.innerHTML = draft.body;

    for (const ext of extensions) {
      ext.applyTransformsForSending({ draft, draftBodyRootNode, recipient });
      if (draft.body !== before) {
        throw new Error(
          'applyTransformsForSending should modify the HTML body DOM (draftBodyRootNode) not the draft.body.'
        );
      }
    }
    return draftBodyRootNode.innerHTML;
  }
}

export class SendDraftTask extends Task {
  static forRedirecting(draft: Message) {
    // Redirect sends the stored body as-is, bypassing composer extensions and editor cleanup.
    return new SendDraftTask({ draft: draft.clone(), source: REDIRECT_SOURCE });
  }

  static forSending(d: Message, { silent }: { silent?: boolean } = {}) {
    const task = new SendDraftTask({});
    task.draft = d.clone();
    task.headerMessageId = task.draft.headerMessageId;
    task.silent = silent;

    // Graph sends one message to every recipient, so tracking extensions get a null recipient
    // and produce one body for all of them (see recipientIsUnknowable). The untracked `self`
    // body is still sent separately: mailsync files it as the Sent copy.
    const account = AccountStore.accountForId(task.draft.accountId);
    const sendsViaGraph = !!(account && account.sendsViaGraph());
    const separateBodies = ComposerExtensionRegistry.extensions().some(
      (ext) => ext.needsPerRecipientBodies && ext.needsPerRecipientBodies(task.draft)
    );

    if (task.draft.plaintext) {
      // Our editor uses zero-width spaces to differentiate between soft and hard newlines
      // when you're editing, and we don't want to send these characters.
      task.draft.body = task.draft.body.replace(new RegExp(ZERO_WIDTH_SPACE, 'g'), '');
    } else {
      const [authored, generated] = splitMarkdownBody(task.draft.body);
      if (authored) {
        task.draft.body = authored + markdownSignatureSpacing(generated);
      }
    }

    if (separateBodies) {
      task.perRecipientBodies = {
        self: task.draft.body,
      };
    }
    if (separateBodies && !sendsViaGraph) {
      task.draft.participants({ includeFrom: false, includeBcc: true }).forEach((recipient) => {
        task.perRecipientBodies[recipient.email] = applyExtensionTransforms(task.draft, recipient);
      });
    } else {
      task.draft.body = applyExtensionTransforms(task.draft, null);
    }

    return task;
  }

  static attributes = {
    ...Task.attributes,

    draft: Attributes.Obj({
      modelKey: 'draft',
      itemClass: Message,
    }),
    headerMessageId: Attributes.String({
      modelKey: 'headerMessageId',
    }),
    perRecipientBodies: Attributes.Obj({
      modelKey: 'perRecipientBodies',
    }),

    silent: Attributes.Boolean({
      modelKey: 'silent',
    }),
  };

  draft: Message;
  perRecipientBodies: { [email: string]: string };
  silent: boolean;
  // These are defined as accessors via Object.defineProperty after class declaration
  declare headerMessageId: string;

  constructor(data: AttributeValues<typeof SendDraftTask.attributes> = {}) {
    super(data);
  }

  // Note: accountId and headerMessageId accessors are defined after class
  // declaration using Object.defineProperty to work around TypeScript 5
  // property/accessor override restrictions

  label() {
    return this.silent ? null : localized('Sending message');
  }

  willBeQueued() {
    if (!this.draft.from[0]) {
      throw new Error('SendDraftTask - you must populate `from` before sending.');
    }
    if (this.source === REDIRECT_SOURCE) {
      const sender = AccountStore.accountForId(this.accountId)?.defaultMe();
      if (!sender || sender.toString() !== this.draft.from[0].toString()) {
        throw new Error(localized('The sending account changed. Choose an account and try again.'));
      }
      return;
    }
    const account = AccountStore.accountForEmail(this.draft.from[0].email);
    if (!account) {
      throw new Error('SendDraftTask - you can only send drafts from a configured account.');
    }
    if (this.draft.accountId !== account.id) {
      throw new Error(
        localized(
          "The from address has changed since you started sending this draft. Double-check the draft and click 'Send' again."
        )
      );
    }
  }

  onSuccess() {
    Actions.draftDeliverySucceeded({
      headerMessageId: this.draft.headerMessageId,
      accountId: this.draft.accountId,
      files: this.draft.files,
    });

    // Play the sending sound
    if (AppEnv.config.get('core.sending.sounds') && !this.silent) {
      SoundRegistry.playSound('send');
    }

    if (this.source === REDIRECT_SOURCE) return;

    // Fire off events to record the usage of open and link tracking
    const extensions = ComposerExtensionRegistry.extensions();
    for (const ext of extensions) {
      if (ext.onSendSuccess) {
        ext.onSendSuccess(this.draft);
      }
    }
    if (this.draft.replyCategoryId && AppEnv.config.get('core.composing.fileReplies')) {
      return this.fileReply().catch((error) => AppEnv.reportError(error));
    }
  }

  private async fileReply() {
    const { accountId, headerMessageId, replyCategoryId } = this.draft;
    const destination = CategoryStore.byId(accountId, replyCategoryId);
    if (!destination || ['sent', 'drafts', 'trash', 'spam', 'all'].includes(destination.role))
      return;

    const messages = await DatabaseStore.findAll<Message>(Message, {
      accountId,
      headerMessageId,
      draft: false,
    });
    if (messages.length !== 1) return;
    if (destination instanceof Label) {
      Actions.queueTask(
        new ChangeLabelsTask({ messages, labelsToAdd: [destination], labelsToRemove: [] })
      );
    } else if (destination instanceof Folder) {
      const sent = messages[0].categories().find((c) => c.role === 'sent');
      if (!sent || messages[0].folderIds().includes(destination.id)) return;
      Actions.queueTask(
        new ChangeFolderTask({ messages, folder: destination, sourceFolderIds: [sent.id] })
      );
    }
  }

  onError({ key, debuginfo }: { key: string; debuginfo: string }) {
    let errorMessage = null;
    let errorDetail = null;

    if (key === 'send-delivery-uncertain') {
      errorMessage =
        this.source === REDIRECT_SOURCE
          ? localized('Delivery could not be confirmed. Check Sent before trying again.')
          : localized(
              'Delivery could not be confirmed. Your draft is still available. Check Sent before trying again.'
            );
    } else if (key === 'no-sent-folder') {
      errorMessage = localized(
        'Your `Sent Mail` folder could not be automatically detected. Visit Preferences > Accounts to choose a Sent folder and then try again.'
      );
      errorDetail = localized(
        'In order to send mail through Mailspring, your email account must have a Sent Mail folder. You can specify a Sent folder manually by visiting Preferences > Accounts and choosing a folder name from the dropdown menu.'
      );
    } else if (key === 'no-trash-folder') {
      errorMessage = localized(
        'Your `Trash` folder could not be automatically detected. Visit Preferences > Accounts to choose a Trash folder and then try again.'
      );
      errorDetail = localized(
        'In order to send mail through Mailspring, your email account must have a Trash folder. You can specify a Trash folder manually by visiting Preferences > Accounts and choosing a folder name from the dropdown menu.'
      );
    } else if (key === 'send-partially-failed') {
      const [smtpError, emails] = debuginfo.split(':::');
      errorMessage = localized(
        "We were unable to deliver this message to some recipients. Click 'See Details' for more information."
      );
      errorDetail = localized(
        `We encountered an SMTP Gateway error that prevented this message from being delivered to all recipients. The message was only sent successfully to these recipients:\n%@\n\nError: %@`,
        emails,
        LocalizedErrorStrings[smtpError]
      );
    } else if (key === 'smtp-auth-disabled') {
      // Signing in through OAuth moves a Microsoft account to Graph sending, unless its
      // organization declines Mail.Send: an Office 365 or Outlook account by reconnecting, an
      // IMAP/SMTP account (outlook.com and Hotmail ones included) by being added again with
      // Microsoft sign-in. A shared mailbox sends over SMTP as its owner and never moves, so
      // only an administrator can help it.
      const account = AccountStore.accountForId(this.draft.accountId);
      const isSharedMailbox =
        account &&
        account.settings.smtp_username &&
        account.settings.smtp_username.toLowerCase() !== account.emailAddress.toLowerCase();
      const signsInWithMicrosoft = account && ['office365', 'outlook'].includes(account.provider);
      if (!account || isSharedMailbox) {
        errorMessage = localized(
          'Microsoft has turned off SMTP sending for this mailbox. An administrator must enable SMTP AUTH for it before Mailspring can send from it.'
        );
      } else if (signsInWithMicrosoft) {
        errorMessage = localized(
          "Microsoft has turned off SMTP sending for this account. Reconnect the account in Preferences > Accounts so Mailspring can send through Microsoft 365. If Microsoft asks for an administrator's approval, an administrator must approve Mailspring's mail permissions or enable SMTP AUTH."
        );
      } else {
        errorMessage = localized(
          'Microsoft has turned off SMTP sending for this account. Remove it in Preferences > Accounts and add it again by choosing Outlook.com or Office 365, so Mailspring signs in with Microsoft and can send through Microsoft 365.'
        );
      }
      errorDetail = debuginfo;
    } else if (key === 'send-failed') {
      errorMessage = localized(
        `Sorry, Mailspring was unable to deliver this message: %@`,
        LocalizedErrorStrings[debuginfo] || debuginfo
      );
    } else {
      errorMessage = localized('We were unable to deliver this message.');
      errorDetail = `${localized(`An unknown error has occurred`)}: ${JSON.stringify({
        key,
        debuginfo,
      })}`;
    }

    if (this.source === REDIRECT_SOURCE) {
      const AttachmentStore: typeof import('../stores/attachment-store').default =
        require('../stores/attachment-store').default;
      if (key !== 'send-delivery-uncertain') {
        AttachmentStore.deleteFilesOwnedByDraft(this.draft.files);
      }
      AppEnv.showErrorDialog(errorMessage, { detail: errorDetail });
      return;
    }

    Actions.draftDeliveryFailed({
      threadId: this.draft.threadId,
      headerMessageId: this.draft.headerMessageId,
      errorMessage,
      errorDetail,
    });
  }
}

// Define accessors using Object.defineProperty to work around TypeScript 5
// property/accessor override restrictions (TS2611)
Object.defineProperty(SendDraftTask.prototype, 'accountId', {
  get(this: SendDraftTask) {
    return this.draft?.accountId;
  },
  set(_a: string) {
    // no-op
  },
  enumerable: true,
  configurable: true,
});

Object.defineProperty(SendDraftTask.prototype, 'headerMessageId', {
  get(this: SendDraftTask) {
    return this.draft?.headerMessageId;
  },
  set(_h: string) {
    // no-op
  },
  enumerable: true,
  configurable: true,
});
