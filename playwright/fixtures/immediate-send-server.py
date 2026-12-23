"""Loopback SMTP and IMAP for the immediate Send smoke."""

import json
import sys
import time
from email import message_from_bytes, policy
from email.message import EmailMessage
from email.utils import formatdate
from pathlib import Path

from fakeimap.server import FakeImapServer
from fakeimap.smtp import FakeSmtpServer

directory = Path(sys.argv[1])
mode = sys.argv[2]
credentials = ("account1@example.test", "synthetic")


def pause_delivery():
    (directory / "delivery-paused").touch()
    while not (directory / "stop").exists():
        time.sleep(0.05)


def pause_sent_lookup(_session, command, args):
    # Only the send task asks for this header, after it receives SMTP 250.
    if command == "FETCH" and b"X-MICROSOFT-ORIGINAL-MESSAGE-ID" in args.upper():
        pause_delivery()
    return False


with FakeImapServer(credentials=credentials, log_path=directory / "imap.log") as imap:
    seed_id = "<send-and-archive-source@example.test>"
    if sys.argv[3:] == ["seed-inbox"]:
        source = EmailMessage()
        source["From"] = "sender@example.test"
        source["To"] = credentials[0]
        source["Subject"] = "Send and Archive smoke"
        source["Message-ID"] = seed_id
        source["Date"] = formatdate()
        source.set_content("Original message in the Inbox.")
        imap.store.append("INBOX", source.as_bytes())
    smtp = FakeSmtpServer(
        credentials=credentials,
        sent_copy=(imap.store, "Sent") if mode == "post-acceptance" else None,
    )
    record = smtp.log

    def log(direction, line):
        record(direction, line)
        if mode == "pre-acceptance" and direction == "C" and line.startswith("MAIL FROM:"):
            pause_delivery()

    smtp.log = log
    if mode == "post-acceptance":
        imap.add_hook("before_command", pause_sent_lookup)
    smtp.start()
    try:
        (directory / "ports.json").write_text(json.dumps({"imap": imap.port, "smtp": smtp.port}))
        while not (directory / "stop").exists():
            messages = [message_from_bytes(item.raw, policy=policy.default) for item in smtp.messages]
            state = {
                "attempts": sum(direction == "C" and line.startswith("MAIL FROM:")
                                for _, direction, line in smtp.transcript),
                "smtp": [
                    {"subject": message["Subject"], "id": message["Message-ID"],
                     "files": {part.get_filename(): part.get_payload(decode=True).decode("utf8")
                               for part in message.iter_attachments()}}
                    for message in messages
                ],
                "sent": [message_from_bytes(item.raw, policy=policy.default)["Message-ID"]
                         for item in imap.store.get("Sent").messages],
                "archived": any(
                    message_from_bytes(item.raw, policy=policy.default)["Message-ID"] == seed_id
                    for item in imap.store.get("Archive").messages
                ),
                "inbox": any(
                    message_from_bytes(item.raw, policy=policy.default)["Message-ID"] == seed_id
                    for item in imap.store.get("INBOX").messages
                ),
            }
            if mode == "reply":
                state["inboxIds"] = [message_from_bytes(item.raw, policy=policy.default)["Message-ID"]
                                     for item in imap.store.get("INBOX").messages]
            snapshot = directory / "mail.tmp"
            snapshot.write_text(json.dumps(state))
            snapshot.replace(directory / "mail.json")
            time.sleep(0.1)
    finally:
        smtp.stop()
