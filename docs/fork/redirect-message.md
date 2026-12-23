# Redirect a message

Open **More message actions → Redirect** on a received or sent message. **From** starts with the original message's account, and you can choose another configured account. **To** starts empty. Enter one or more email addresses separated by commas or new lines, review both fields and choose **Send redirect**.

Redirect sends a new message through the selected account using its default sending identity. The outgoing message goes only to the addresses in **To**. Redirect preserves the stored subject, body and attachments, including inline images. Only the sender and recipients are editable in the dialog.

Redirect uses the same independent attachment copies as Edit as New. The copy goes straight to the sync engine's Send task, which builds outgoing MIME with a fresh Message-ID. This bypasses composer changes such as signatures, tracking and automatic Cc or Bcc. The source message stays in place.

**Send redirect** queues delivery immediately. If the body is loading or an attachment is unavailable, open the original and let its content load before you retry.
