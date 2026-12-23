import { Actions, AttachmentStore, File, Message, SendDraftTask } from 'mailspring-exports';

describe('SendDraftTask interrupted delivery', function () {
  const error = { key: 'send-delivery-uncertain', debuginfo: 'Delivery was interrupted' };

  it('tells the author to check Sent and leaves the draft available', function () {
    const draft = new Message({ headerMessageId: 'draft@example.test' });
    const failed = spyOn(Actions, 'draftDeliveryFailed');
    const succeeded = spyOn(Actions, 'draftDeliverySucceeded');

    new SendDraftTask({ draft }).onError(error);

    expect(failed.mostRecentCall.args[0].headerMessageId).toBe(draft.headerMessageId);
    expect(failed.mostRecentCall.args[0].errorMessage).toContain('Check Sent before trying again');
    expect(succeeded).not.toHaveBeenCalled();
  });

  it('keeps the staged attachments of a legacy redirect whose delivery is uncertain', function () {
    const draft = new Message({ files: [new File({ id: 'local-test', filename: 'note.txt' })] });
    const remove = spyOn(AttachmentStore, 'deleteFilesOwnedByDraft');
    const dialog = spyOn(AppEnv, 'showErrorDialog');

    new SendDraftTask({ draft, source: 'redirect' }).onError(error);

    expect(dialog.mostRecentCall.args[0]).toContain('Check Sent before trying again');
    expect(remove).not.toHaveBeenCalled();
  });
});
