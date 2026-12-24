"""Loopback mailbox with two siblings and controllable SMTP for marker smoke."""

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
credentials = ("account1@example.test", "synthetic")

with FakeImapServer(credentials=credentials, log_path=directory / "imap.log") as imap:
    other_imap = None
    if sys.argv[2:] == ["cross-account"]:
        other_imap = FakeImapServer(credentials=("account2@example.test", "synthetic"),
                                    log_path=directory / "other-imap.log").start()
    for index, name in enumerate(("older", "newer")):
        source = EmailMessage()
        source["From"] = f"{name}@example.test"
        source["To"] = credentials[0]
        source["Cc"] = "copy@example.test"
        source["Subject"] = "Original message markers smoke"
        source["Message-ID"] = f"<{name}-markers@example.test>"
        source["Date"] = formatdate(time.time() - 120 + index * 60)
        if index:
            source["References"] = "<older-markers@example.test>"
            source["In-Reply-To"] = "<older-markers@example.test>"
        source.set_content(f"The {name} original message.")
        raw = source.as_bytes(policy=policy.SMTP)
        (directory / f"{name}.eml").write_bytes(raw)
        imap.store.append("INBOX", raw)
    smtp = FakeSmtpServer(credentials=credentials)
    record = smtp.log

    def log(direction, line):
        if direction == "S" and line.startswith("535 ") and (directory / "delay-rejection").exists():
            with (directory / "smtp.log").open("a") as trace:
                trace.write(f"{time.time():.3f} Holding SMTP rejection for 11 seconds\n")
            time.sleep(11)
        record(direction, line)
        with (directory / "smtp.log").open("a") as trace:
            trace.write(f"{time.time():.3f} {direction} {line}\n")
        if direction == "C" and line.startswith("MAIL FROM:"):
            (directory / "submission-started").touch()
            while (directory / "hold").exists() and not (directory / "stop").exists():
                time.sleep(0.05)

    smtp.log = log
    smtp.start()
    try:
        (directory / "ports.json").write_text(json.dumps({
            "imap": imap.port, "smtp": smtp.port,
            "otherImap": other_imap.port if other_imap else None,
        }))
        while not (directory / "stop").exists():
            smtp.auth_response = "535 5.7.8 Synthetic rejection" if (directory / "reject").exists() else None
            state = {
                "count": len(smtp.messages),
                "recipients": [message.recipients for message in smtp.messages],
                "senders": [message.sender for message in smtp.messages],
                "attachedMessages": [[{
                    "id": part.get_payload()[0]["Message-ID"],
                    "body": part.get_payload()[0].get_payload(decode=True).decode("utf8"),
                }
                                      for part in message_from_bytes(message.raw).walk()
                                      if part.get_content_type() == "message/rfc822"]
                                     for message in smtp.messages],
                "rejecting": smtp.auth_response is not None,
                "originalFolders": {
                    folder: [message_from_bytes(message.raw)["Message-ID"]
                             for message in imap.store.get(folder).messages
                             if message_from_bytes(message.raw)["Message-ID"] in
                             ("<older-markers@example.test>", "<newer-markers@example.test>")]
                    for folder in ("INBOX", "Archive")
                },
            }
            for index, message in enumerate(smtp.messages):
                (directory / f"submitted-{index}.eml").write_bytes(message.raw)
            snapshot = directory / "mail.tmp"
            snapshot.write_text(json.dumps(state))
            snapshot.replace(directory / "mail.json")
            time.sleep(0.05)
    finally:
        smtp.stop()
        if other_imap:
            other_imap.stop()
