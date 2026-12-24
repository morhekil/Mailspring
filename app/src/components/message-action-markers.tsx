import React from 'react';
import { localized, Message } from 'mailspring-exports';
import { ArrowRight, Reply, Reroute } from './svg-icons';

const ACTIONS = [
  { key: 'replied', label: () => localized('Replied'), Icon: Reply },
  { key: 'forwarded', label: () => localized('Forwarded'), Icon: ArrowRight },
  { key: 'redirected', label: () => localized('Redirected'), Icon: Reroute },
] as const;

/** Each action taken on any of the messages, once, in display order. */
function actionsTaken(messages: Message[]) {
  return ACTIONS.filter(({ key }) => messages.some((message) => !message.draft && message[key]));
}

export function messageActionLabels(messages: Message[]) {
  return actionsTaken(messages).map(({ label }) => label());
}

/** Status only: replying, forwarding and redirecting stay in the message's own controls. */
export default function MessageActionMarkers({ messages }: { messages: Message[] }) {
  const actions = actionsTaken(messages);
  if (actions.length === 0) return null;
  return (
    <span className="message-action-markers">
      {actions.map(({ key, label, Icon }) => (
        <span
          key={key}
          className="message-action-marker"
          data-action={key}
          role="img"
          aria-label={label()}
          title={label()}
        >
          <Icon size={14} strokeWidth={2.2} />
        </span>
      ))}
    </span>
  );
}
