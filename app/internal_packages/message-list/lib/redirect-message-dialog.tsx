import React, { useLayoutEffect, useRef, useState } from 'react';
import { AccountStore, Contact, DraftStore, Message, localized } from 'mailspring-exports';

export default function RedirectMessageDialog({
  message,
  onClose,
}: {
  message: Message;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const recipientField = useRef<HTMLTextAreaElement>(null);
  const accounts = AccountStore.accounts();
  const [accountId, setAccountId] = useState(
    () => AccountStore.accountForId(message.accountId)?.id ?? accounts[0]?.id ?? ''
  );
  const [addresses, setAddresses] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const account = accounts.find((item) => item.id === accountId);
  const sender = account?.defaultMe();
  const aliasEmail = sender?.email !== account?.emailAddress ? sender.email : null;

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    recipientField.current.focus();
    return () => element.close();
  }, []);

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (sending) return;

    const to = addresses
      .split(/[,\n]/)
      .map((email) => email.trim())
      .filter(Boolean)
      .map((email) => new Contact({ email }));
    setError('');
    setSending(true);
    try {
      await DraftStore.redirectMessage(message, accountId, to);
      onClose();
    } catch (err) {
      setError(err.message);
      setSending(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="redirect-message-dialog"
      aria-labelledby="redirect-message-title"
      onKeyDown={(event) => event.stopPropagation()}
      onKeyPress={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        if (!sending) onClose();
      }}
    >
      <form onSubmit={send}>
        <header>
          <h2 id="redirect-message-title">{localized('Redirect message')}</h2>
          <p dir="auto">{message.subject || localized('(No Subject)')}</p>
          <p>
            {localized('Recipients will see the original headers, including any Bcc addresses.')}
          </p>
        </header>
        <div>
          <label htmlFor="redirect-message-from">{localized('Send through')}</label>
          <select
            id="redirect-message-from"
            value={accountId}
            title={sender?.toString()}
            aria-describedby={aliasEmail ? 'redirect-message-sender' : undefined}
            disabled={sending}
            onChange={(e) => setAccountId(e.target.value)}
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.emailAddress}
              </option>
            ))}
          </select>
          {aliasEmail && (
            <div id="redirect-message-sender" dir="auto">
              {aliasEmail}
            </div>
          )}
        </div>
        <div>
          <label htmlFor="redirect-message-to">{localized('Redirect to')}</label>
          <textarea
            id="redirect-message-to"
            ref={recipientField}
            rows={3}
            dir="auto"
            spellCheck={false}
            aria-describedby="redirect-message-to-help"
            disabled={sending}
            value={addresses}
            onChange={(event) => {
              setAddresses(event.target.value);
              setError('');
            }}
          />
          <div id="redirect-message-to-help">
            {localized('Separate email addresses with commas or new lines.')}
          </div>
        </div>
        {error && <div role="alert">{error}</div>}
        <footer>
          <button type="button" className="btn" disabled={sending} onClick={onClose}>
            {localized('Cancel')}
          </button>
          <button
            type="submit"
            className="btn"
            disabled={sending || !addresses.trim() || !accountId}
          >
            {sending ? localized('Sending message') : localized('Send redirect')}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
