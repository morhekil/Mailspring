"""Loopback SMTP and IMAP for the immediate Send smoke."""

import json
import sys
import time
from email import message_from_bytes, policy
from pathlib import Path

from fakeimap.server import FakeImapServer
from fakeimap.smtp import FakeSmtpServer

directory = Path(sys.argv[1])
credentials = ("account1@example.test", "synthetic")
with FakeImapServer(credentials=credentials) as imap:
    smtp = FakeSmtpServer(credentials=credentials).start()
    try:
        (directory / "ports.json").write_text(json.dumps({"imap": imap.port, "smtp": smtp.port}))
        while not (directory / "stop").exists():
            messages = [message_from_bytes(item.raw, policy=policy.default) for item in smtp.messages]
            state = {
                "smtp": [
                    {"subject": message["Subject"], "id": message["Message-ID"],
                     "files": {part.get_filename(): part.get_payload(decode=True).decode("utf8")
                               for part in message.iter_attachments()}}
                    for message in messages
                ],
                "sent": [message_from_bytes(item.raw, policy=policy.default)["Message-ID"]
                         for item in imap.store.get("Sent").messages],
            }
            snapshot = directory / "mail.tmp"
            snapshot.write_text(json.dumps(state))
            snapshot.replace(directory / "mail.json")
            time.sleep(0.1)
    finally:
        smtp.stop()
