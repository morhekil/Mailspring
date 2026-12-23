# Redirect a message

Right-click a received or sent message in the mailbox list and choose **Redirect**. If the list groups messages by conversation, the action uses the newest visible message in the conversation, skipping drafts. To choose an earlier message, expand it in the reader and click the three dots beside Reply. Choose **Redirect** from the **More message actions** menu.

**Send through** defaults to the original account. Choose an SMTP account and enter one or more addresses under **Redirect to**, separated by commas or new lines. Review the addresses and choose **Send redirect**.

Mailspring fetches the original message from the server and submits it unchanged. The selected account's default sending address and the new recipients go in the SMTP envelope only. The original From, To, Cc, Date, Message-ID, body and attachments stay intact. **Any Bcc addresses in the original headers will also be visible to the new recipients.**

Redirect leaves the source in place. It skips the composer, signatures, tracking and automatic recipients. If the original is unavailable, try again when the source account is online. Microsoft Graph can't set a separate SMTP envelope, so choose an SMTP sending account.

Your mail provider may reject the message, change its headers or save a copy in Sent. Mailspring doesn't file a second copy. If delivery is uncertain, check with the recipient before trying again.
