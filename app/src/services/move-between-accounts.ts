import { createHash } from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AccountStore,
  Category,
  CategoryStore,
  ChangeFolderTask,
  DatabaseStore,
  Folder,
  GetMessageRFC2822Task,
  Message,
  Task,
  TaskQueue,
  Thread,
  localized,
  imapUtf7,
} from 'mailspring-exports';
import { ImportMessagesTask } from '../flux/tasks/import-messages-task';
import { TaskLocalError } from '../flux/stores/task-queue';

export function moveDestinationPath(category: Category) {
  return category.path === 'INBOX' ? category.displayName : imapUtf7.decode(category.path);
}

export function moveDestinationAccount(accountId: string) {
  const account = AccountStore.accountForId(accountId);
  if (account?.label && account.label !== account.emailAddress) {
    return `${account.label} (${account.emailAddress})`;
  }
  return account?.emailAddress || '';
}

export function reportMoveFailure(error: Error) {
  AppEnv.showErrorDialog({ title: localized('Could not move messages'), message: error.message });
}

export function canMoveBetweenAccounts(
  accountIds: string[],
  destination: Category,
  sourceCategories: Category[]
) {
  return (
    accountIds.length > 0 &&
    !accountIds.includes(destination.accountId) &&
    !!AccountStore.accountForId(destination.accountId) &&
    !destination.isLockedCategory() &&
    destination.role !== 'snoozed' &&
    accountIds.every(
      (id) =>
        !!AccountStore.accountForId(id) &&
        CategoryStore.getTrashCategory(id) instanceof Folder &&
        !sourceCategories.some(
          (category) =>
            category.accountId === id && (category.isLockedCategory() || category.role === 'trash')
        )
    )
  );
}

async function performRemotely<T extends Task>(task: T, failureMessage: string): Promise<T> {
  const local = await TaskQueue.queueAndWaitForLocal(task);
  const result =
    local.status === Task.Status.Remote ? await TaskQueue.waitForPerformRemote(task) : local;
  if (!result || result.status !== Task.Status.Complete || result.error) {
    throw new Error(failureMessage);
  }
  return result;
}

const inFlight = new Set<string>();

export async function moveBetweenAccounts(
  selection: Thread[],
  destination: Category,
  sourceCategories: Category[]
) {
  const accountIds = [...new Set(selection.map((item) => item.accountId))];
  if (!canMoveBetweenAccounts(accountIds, destination, sourceCategories)) {
    throw new Error(
      localized(
        'Choose an available folder in another account, and select messages outside Drafts, Sent, and Trash.'
      )
    );
  }

  const selectedMessageIds = selection.flatMap((item) =>
    item.listMessage ? [item.listMessage.id] : []
  );
  const threadIds = selection.filter((item) => !item.listMessage).map((item) => item.id);
  const selectedMessages = await DatabaseStore.modelify<Message>(Message, selectedMessageIds);
  const threadMessages = threadIds.length
    ? await DatabaseStore.findAll<Message>(Message, { threadId: threadIds, draft: false })
    : [];
  const messages = [
    ...new Map([...selectedMessages, ...threadMessages].map((m) => [m.id, m])).values(),
  ];
  if (
    selectedMessages.length !== selectedMessageIds.length ||
    threadIds.some((id) => !threadMessages.some((message) => message.threadId === id)) ||
    messages.some((message) => message.draft || !accountIds.includes(message.accountId))
  ) {
    throw new Error(
      localized(
        'Some selected messages are no longer available. Refresh the source folder and try again.'
      )
    );
  }
  if (messages.some((message) => inFlight.has(message.id))) {
    throw new Error(
      localized('A selected message is already being moved. Wait for the move to finish.')
    );
  }

  messages.forEach((message) => inFlight.add(message.id));
  let directory: string;
  try {
    const checkpoints = path.join(AppEnv.getConfigDirPath(), 'cross-account-transfers');
    await fs.promises.mkdir(checkpoints, { recursive: true, mode: 0o700 });
    directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mailspring-transfer-'));
    const items = [];
    for (const [index, message] of messages.entries()) {
      const filepath = path.join(directory, `${index}.eml`);
      const failure = localized(
        'Could not fetch a complete message from the source account. Check that the source account is online and try again.'
      );
      await performRemotely(
        new GetMessageRFC2822Task({
          accountId: message.accountId,
          messageId: message.id,
          filepath,
        }),
        failure
      );
      if (!(await fs.promises.stat(filepath).catch(() => null))?.size) {
        throw new Error(failure);
      }
      const checkpointId = createHash('sha256')
        .update(
          JSON.stringify([message.accountId, message.id, destination.accountId, destination.id])
        )
        .digest('hex');
      items.push({
        filepath,
        checkpointPath: path.join(checkpoints, checkpointId),
        date: message.date ? Math.floor(+message.date / 1000) : -1,
        unread: !!message.unread,
        starred: !!message.starred,
      });
    }

    const failure = localized(
      'Could not verify the complete destination copies. The source messages were kept. Try the same move again to check the destination.'
    );
    const imported = await performRemotely(
      new ImportMessagesTask({
        accountId: destination.accountId,
        categoryId: destination.id,
        items,
      }),
      failure
    );
    if (!imported.verified) throw new Error(failure);

    for (const accountId of accountIds) {
      const folder = CategoryStore.getTrashCategory(accountId);
      if (!(folder instanceof Folder)) {
        throw new Error(
          localized(
            'The destination copy was verified, but the source Trash folder is unavailable. Check the source account.'
          )
        );
      }
      const sourceMessages = messages.filter((message) => message.accountId === accountId);
      await performRemotely(
        new ChangeFolderTask({
          accountId,
          folder,
          messages: sourceMessages,
          canBeUndone: false,
        }),
        localized(
          'The destination copy was verified, but Mailspring could not move the original to Trash. Check the source account.'
        )
      );
      await Promise.all(
        items
          .filter((_, index) => messages[index].accountId === accountId)
          .map(({ checkpointPath }) =>
            fs.promises.rm(checkpointPath, { force: true }).catch(AppEnv.reportError)
          )
      );
    }
  } catch (error) {
    if (error instanceof TaskLocalError && error.code === 'task-unconfirmed') {
      // A resumable import may still need the original files.
      directory = undefined;
    }
    throw error;
  } finally {
    messages.forEach((message) => inFlight.delete(message.id));
    if (directory) {
      await fs.promises.rm(directory, { recursive: true, force: true }).catch(AppEnv.reportError);
    }
  }
}
