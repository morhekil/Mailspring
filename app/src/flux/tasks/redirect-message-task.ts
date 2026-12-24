import { Task } from './task';
import * as Attributes from '../attributes';
import { AccountStore } from '../stores/account-store';
import { AttributeValues } from '../models/model';
import { discardStagedEml } from '../../services/eml-utils';
import { localized } from '../../intl';
import SoundRegistry from '../../registries/sound-registry';

export class RedirectMessageTask extends Task {
  static attributes = {
    ...Task.attributes,
    filepath: Attributes.String({ modelKey: 'filepath' }),
    originalMessageId: Attributes.String({ modelKey: 'originalMessageId' }),
    originalMessageAccountId: Attributes.String({ modelKey: 'originalMessageAccountId' }),
    sender: Attributes.String({ modelKey: 'sender' }),
    recipients: Attributes.Collection({ modelKey: 'recipients' }),
    submitted: Attributes.Boolean({ modelKey: 'submitted' }),
  };

  filepath: string;
  sender: string;
  submitted: boolean;

  constructor(data: AttributeValues<typeof RedirectMessageTask.attributes> = {}) {
    super(data);
  }

  willBeQueued() {
    const account = AccountStore.accountForId(this.accountId);
    if (!account || account.sendsViaGraph() || account.defaultMe().email !== this.sender) {
      throw new Error(localized('The sending account changed. Choose an account and try again.'));
    }
  }

  label() {
    return localized('Sending message');
  }

  onSuccess() {
    discardStagedEml(this.filepath);
    // Older engines complete unknown tasks without submitting them.
    if (!this.submitted) {
      AppEnv.showErrorDialog(localized('Update Mailsync before redirecting messages.'));
    } else if (AppEnv.config.get('core.sending.sounds')) {
      SoundRegistry.playSound('send');
    }
  }

  onError({ key, debuginfo }: { key: string; debuginfo: string }) {
    discardStagedEml(this.filepath);
    if (key === 'send-delivery-uncertain') {
      AppEnv.showErrorDialog(
        localized(
          'Check with the recipient before redirecting again. Delivery could not be confirmed.'
        )
      );
    } else {
      AppEnv.showErrorDialog(localized('Could not redirect the message.'), { detail: debuginfo });
    }
  }
}
