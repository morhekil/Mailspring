import { EventEmitter } from 'events';
import { PassThrough, Writable } from 'stream';
import { Account } from 'mailspring-exports';
import { lastJSONResponse, lastLoggedException, MailsyncProcess } from '../src/mailsync-process';

const childProcess = require('child_process') as typeof import('child_process');

describe('lastJSONResponse', function () {
  it('reads a result that has no trailing newline', function () {
    expect(lastJSONResponse('{"error":null}')).toEqual({ error: null });
  });

  it('skips the progress lines mailsync prints before the result', function () {
    expect(lastJSONResponse('Running Setup\n{"error":null}')).toEqual({ error: null });
  });

  it('tolerates a trailing newline and blank lines', function () {
    expect(lastJSONResponse('{"error":null}\n\n')).toEqual({ error: null });
  });

  it('returns the last result when several objects were written', function () {
    expect(lastJSONResponse('{"error":"first"}\n{"error":"second"}\n')).toEqual({
      error: 'second',
    });
  });

  it('returns null when nothing on stdout is JSON', function () {
    expect(lastJSONResponse('Error: Could not load libtidy.\nInstall libtidy.\n')).toBe(null);
  });

  it('reads a result written with Windows line endings', function () {
    // mailsync's stdout is in text mode on Windows, so every newline arrives as CRLF and
    // the result line carries a trailing carriage return.
    expect(lastJSONResponse('Running Setup\r\n{"error":null}\r\n')).toEqual({ error: null });
  });

  it('returns null for empty output', function () {
    expect(lastJSONResponse('')).toBe(null);
  });

  it('ignores a truncated object at the end of the stream', function () {
    expect(lastJSONResponse('{"error":null}\n{"error":')).toEqual({ error: null });
  });
});

describe('lastLoggedException', function () {
  const block = (details: string) =>
    `[critical] \n***\n*** Mailspring Sync \n*** An exception occurred during program execution: \n*** ${details}\n***\n`;

  it('keeps only the exception mailsync logged last', function () {
    const stderr = block('{"key":"ErrorAuthentication"}') + block('A segmentation fault (SIGSEGV)');
    const result = lastLoggedException(stderr);
    expect(result).toContain('SIGSEGV');
    expect(result).not.toContain('ErrorAuthentication');
  });

  it('finds the last exception in output written with Windows line endings', function () {
    const stderr = (block('{"key":"ErrorAuthentication"}') + block('SIGSEGV')).replace(
      /\n/g,
      '\r\n'
    );
    expect(lastLoggedException(stderr)).not.toContain('ErrorAuthentication');
  });

  it('returns output with no logged exception unchanged', function () {
    expect(lastLoggedException('dyld: Library not loaded\n')).toBe('dyld: Library not loaded\n');
  });
});

describe('accumulating mailsync stdout', function () {
  // mailsync's result line carries the whole IMAP/SMTP conversation in `test` mode, so it
  // routinely spans more than one 64KB chunk, and a server error or account name is often
  // non-ASCII. Decoding each chunk on its own splits any multi-byte character that lands on
  // a boundary into two replacement characters.
  const payload = '{"error":"Café serveur"}';
  const bytes = Buffer.from(payload, 'utf-8');
  const splitAt = bytes.indexOf(0xc3) + 1; // between the two bytes of 'é'
  const chunks = [bytes.subarray(0, splitAt), bytes.subarray(splitAt)];

  it('mangles a character split across chunks when each chunk is decoded alone', function () {
    const perChunk = chunks.map((c) => c.toString('utf-8')).join('');
    expect(perChunk).not.toEqual(payload);
    expect(perChunk).toContain('�');
    expect(lastJSONResponse(perChunk).error).not.toEqual('Café serveur');
  });

  it('preserves it when the bytes are joined before decoding', function () {
    const joined = Buffer.concat(chunks).toString('utf-8');
    expect(joined).toEqual(payload);
    expect(lastJSONResponse(joined)).toEqual({ error: 'Café serveur' });
  });
});

describe('Mailsync command startup', function () {
  let client: MailsyncProcess;
  let child;
  let lines: string[];

  beforeEach(function () {
    lines = [];
    child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stdin: new Writable({
        write(chunk, _encoding, done) {
          lines.push(...chunk.toString().trim().split('\n'));
          done();
        },
      }),
      pid: 123,
      killed: false,
      exitCode: null,
      signalCode: null,
      kill() {
        child.killed = true;
      },
    });
    spyOn(childProcess, 'spawn').andReturn(child);
    client = new MailsyncProcess({ configDirPath: '/tmp', resourcePath: '/tmp', verbose: false });
    client.account = new Account({ id: 'synthetic' });
    client.sync();
  });

  it('submits each command after the account and identity, in queue order', async function () {
    client.sendMessage({ type: 'queue-task', task: { id: 'early' } });
    client.sendMessage({ type: 'cancel-task', taskId: 'early' });
    expect(lines).toEqual([]);

    const ready = new Promise<void>((resolve) => client.once('ready', resolve));
    child.stdout.write('Waiting for Account JSON:\n');
    await ready;
    client.sendMessage({ type: 'wake-workers' });
    expect(lines.map((line) => JSON.parse(line))).toEqual([
      JSON.parse(JSON.stringify(client.account)),
      null,
      { type: 'queue-task', task: { id: 'early' } },
      { type: 'cancel-task', taskId: 'early' },
      { type: 'wake-workers' },
    ]);
  });

  it('does not flush startup commands when stdout drains from a killed child', async function () {
    const ready = jasmine.createSpy('ready');
    client.on('ready', ready);
    client.sendMessage({ type: 'queue-task', task: { id: 'lost' } });
    client.kill();
    child.stdout.write('Waiting for Account JSON:\n');
    await new Promise((resolve) => setImmediate(resolve));
    child.emit('close', null, 'SIGTERM');

    expect(lines).toEqual([]);
    expect(ready).not.toHaveBeenCalled();
  });
});

describe('interpreting a mailsync exit', function () {
  let proc: MailsyncProcess = null;
  let child: any = null;

  beforeEach(function () {
    proc = new MailsyncProcess({ configDirPath: '/tmp', resourcePath: '/tmp', verbose: false });
    child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    spyOn(proc as any, '_spawnProcess').andCallFake(() => {
      (proc as any)._proc = child;
    });
  });

  it('drains stdout before reporting a broken pipe as closed', function () {
    child.pid = 123;
    child.exitCode = null;
    child.signalCode = null;
    child.stdin = new EventEmitter();
    child.kill = jasmine.createSpy('kill');
    const events = [];
    proc.on('close', () => events.push('closed'));
    proc.on('deltas', (deltas) => events.push(...deltas));
    proc.sync();

    child.stdin.emit('error', new Error('EPIPE'));
    child.emit('exit', null, 'SIGTERM');
    expect(events).toEqual([]);

    child.stdout.emit('data', Buffer.from('{"modelClass":"SyncbackDraftTask"}\n'));
    child.emit('close', null, 'SIGTERM');
    expect(events).toEqual(['{"modelClass":"SyncbackDraftTask"}', 'closed']);
  });

  const errorFromTest = (stdout: string, code: number) => {
    const promise = proc.test();
    child.stdout.emit('data', Buffer.from(stdout, 'utf-8'));
    child.emit('close', code, null);
    return promise.then(
      () => {
        throw new Error('expected `test` to reject');
      },
      (err) => err
    );
  };

  it('flags a failure the engine classified as this machine being offline', async function () {
    const err = await errorFromTest(
      '{"error":"ErrorConnection","error_service":"imap","error_offline":true,"log":"..."}',
      1
    );
    expect(err.isNetworkError).toBe(true);
  });

  it('does not flag a failure the server itself reported', async function () {
    const err = await errorFromTest(
      '{"error":"ErrorAuthentication","error_service":"imap","error_offline":false,"log":"..."}',
      1
    );
    expect(err.isNetworkError).toBe(false);
  });

  it('does not flag a result from an engine that predates the field', async function () {
    const err = await errorFromTest('{"error":"ErrorConnection","error_service":"imap"}', 1);
    expect(err.isNetworkError).toBe(false);
  });

  it('reports a crash as an unknown error, whatever the dump contains', async function () {
    const err = await errorFromTest('terminate called\n{"offline":true,"retryable":true', 134);
    expect(err.message).toContain('mailsync: 134');
    expect(err.isNetworkError).toBe(undefined);
  });
});
