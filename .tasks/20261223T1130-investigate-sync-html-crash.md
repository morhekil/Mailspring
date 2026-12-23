---
title: Investigate the sync engine crash while prefetching HTML mail
parent: 20261223T1113-move-mail-between-accounts
created_at: 2026-12-23T11:30:00+11:00
---

An arm64 Release build of Mailsync `6f54847721ccb28108343489ffc4d2bd736dce63` built with Xcode 27.3 crashed on initial sync against the Dovecot loopback fake. The source mailbox contained `harness.mailgen.message(1, html=True, attachment=('test.bin', bytes(range(256))))`. The same MIME fixture with `age_days=90` passed initial sync and could be fetched in full.

The crash happened before either transfer task was queued. The stack starts in `outsink_putByte` and reaches `tidyParseBuffer` through `MCString::flattenHTMLAndShowBlockquoteAndLink`. See `/tmp/ms-transfer.sKeZfs/engine-red-3/test_import_checks_destination0/c-source/stderr.log`. Reproduce with the original fixture and compare the same pinned engine across release build environments.
