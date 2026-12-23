export interface SerializedDraft {
  aid: string;
  body: string;
  files: { id: string; filename: string }[];
  hMsgId: string;
  rthMsgId?: string;
  subject: string;
  threadId: string;
}

export interface DraftLookup {
  draft?: boolean;
  headerMessageId?: string;
}

export interface QueuedTask {
  id: string;
  toJSON(): Record<string, unknown>;
}
