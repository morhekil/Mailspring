import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { atomicWriteFileSync } from '../../fs-utils';

function checksum(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function recordPath(headerMessageId: string) {
  return path.join(
    AppEnv.getConfigDirPath(),
    'markdown-drafts',
    checksum(headerMessageId) + '.json'
  );
}

export function loadMarkdownDraft(headerMessageId: string, body: string): string | null {
  if (!headerMessageId || typeof body !== 'string') return null;
  try {
    const record = JSON.parse(fs.readFileSync(recordPath(headerMessageId), 'utf8'));
    if (
      record?.mode === 'markdown' &&
      typeof record.source === 'string' &&
      record.html === checksum(body)
    ) {
      return record.source;
    }
  } catch (error) {
    // Parse errors may include private source. Report only the operation.
    if (error.code !== 'ENOENT') console.warn('Could not read the local Markdown draft.');
  }
  return null;
}

export function saveMarkdownDraft(headerMessageId: string, source: string, body: string) {
  const file = recordPath(headerMessageId);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    atomicWriteFileSync(file, JSON.stringify({ mode: 'markdown', source, html: checksum(body) }));
    return true;
  } catch {
    // Distinct Markdown edits can produce identical HTML and pass the same checksum.
    removeMarkdownDraft(headerMessageId);
    console.warn('Could not save the local Markdown source. The draft will still save as HTML.');
    return false;
  }
}

export function removeMarkdownDraft(headerMessageId: string) {
  if (!headerMessageId) return true;
  try {
    const file = recordPath(headerMessageId);
    fs.rmSync(file, { force: true });
    // atomicWriteFileSync may have stopped between writing the source and renaming it.
    const directory = path.dirname(file);
    const prefix = path.basename(file) + '.local-';
    for (const name of fs.readdirSync(directory)) {
      if (name.startsWith(prefix) && name.endsWith('.bak')) {
        fs.rmSync(path.join(directory, name), { force: true });
      }
    }
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    console.warn('Could not remove the local Markdown draft.');
    return false;
  }
}
