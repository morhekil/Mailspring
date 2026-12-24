import React from 'react';
import { localized, Actions, TaskFactory, ExtensionRegistry } from 'mailspring-exports';
import { ThreadWithMessagesMetadata } from './types';

function iconClassNames(thread: ThreadWithMessagesMetadata) {
  if (!thread) {
    return 'thread-icon-star-on-hover';
  }

  const extensionIconClassNames = ExtensionRegistry.ThreadList.extensions()
    .filter((ext) => ext.cssClassNamesForThreadListIcon != null)
    .reduce((prev, ext) => prev + ' ' + ext.cssClassNamesForThreadListIcon(thread), '')
    .trim();
  if (extensionIconClassNames.length > 0) {
    return extensionIconClassNames;
  }

  if (thread.starred) {
    return 'thread-icon-star';
  }
  if (thread.unread) {
    return 'thread-icon-unread thread-icon-star-on-hover';
  }

  return 'thread-icon-none thread-icon-star-on-hover';
}

const ThreadListIcon: React.FC<{ thread: ThreadWithMessagesMetadata }> = React.memo(
  ({ thread }) => {
    const starred = thread && thread.starred;
    const ariaLabel = starred ? localized('Unstar') : localized('Star');

    const onToggleStar = (event: React.MouseEvent | React.KeyboardEvent) => {
      Actions.queueTask(
        TaskFactory.taskForInvertingStarred({
          threads: [thread],
          source: 'Thread List Icon',
        })
      );
      event.stopPropagation();
    };

    const onKeyDown = (event: React.KeyboardEvent) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onToggleStar(event);
      }
    };

    return (
      <div
        className={`thread-icon ${iconClassNames(thread)}`}
        role="button"
        tabIndex={-1}
        aria-label={ariaLabel}
        aria-pressed={starred || false}
        title={ariaLabel}
        onClick={onToggleStar}
        onKeyDown={onKeyDown}
      />
    );
  },
  (prev, next) => prev.thread === next.thread
);
ThreadListIcon.displayName = 'ThreadListIcon';

export default ThreadListIcon;
