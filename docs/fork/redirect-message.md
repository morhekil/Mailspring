# Redirect a message

Redirect sends a new message through the selected account. The outgoing message uses that account's default sending identity and the recipients entered for the redirect. It preserves the stored subject, body and attachments, including inline images.

Redirect uses the same independent attachment copies as Edit as New. The copy goes straight to the sync engine's Send task, which builds outgoing MIME with a fresh Message-ID. This bypasses composer changes such as signatures, tracking and automatic Cc or Bcc. The source message stays in place.
