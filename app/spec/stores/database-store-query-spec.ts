import { EventEmitter, once } from 'events';
import childProcess from 'child_process';
import fs from 'fs';
import path from 'path';
import { clearTimeout, setTimeout } from 'timers';
import Sqlite3 from 'better-sqlite3';
import DatabaseStore from '../../src/flux/stores/database-store';

describe('DatabaseStore._query', () => {
  let wasOpen;

  beforeEach(() => {
    jasmine.unspy(DatabaseStore, '_query');
    wasOpen = DatabaseStore._open;
    DatabaseStore._open = true;
  });

  afterEach(() => {
    DatabaseStore._open = wasOpen;
    DatabaseStore._agent = null;
    DatabaseStore._agentSpawnFailed = false;
  });

  it('rejects when the query fails in this process', async () => {
    spyOn(DatabaseStore, '_executeLocally').andCallFake(async () => {
      throw new Error('no such column: foo');
    });
    let error = null;
    await DatabaseStore._query('SELECT foo FROM Thread').catch((e) => (error = e));
    expect(error.message).toContain('no such column');
  });

  const startAgent = () => {
    const agent: any = new EventEmitter();
    agent.send = jasmine.createSpy('send');
    agent.kill = () => {};
    spyOn(childProcess, 'fork').andReturn(agent);
    return agent;
  };

  it('runs a query in this process when the agent exits before answering it', async () => {
    const agent = startAgent();
    spyOn(DatabaseStore, '_executeLocally').andCallFake(async () => [{ id: 't1' }]);

    const pending = DatabaseStore._query('SELECT * FROM Thread', [], true);
    await Promise.resolve();
    expect(agent.send).toHaveBeenCalled();
    agent.emit('close', 0);

    expect(await pending).toEqual([{ id: 't1' }]);
    expect(DatabaseStore._agent).toBe(null);
  });

  it('rejects that query if it fails in this process too', async () => {
    const agent = startAgent();
    spyOn(DatabaseStore, '_executeLocally').andCallFake(async () => {
      throw new Error('unable to open database file');
    });

    const pending = DatabaseStore._query('SELECT * FROM Thread', [], true);
    await Promise.resolve();
    agent.emit('close', 1);

    let error = null;
    await pending.catch((e) => (error = e));
    expect(error.message).toContain('unable to open database file');
  });

  it('exits when its parent disconnects after a query', async () => {
    const dir = fs.mkdtempSync(path.join(AppEnv.getConfigDirPath(), 'database-agent-'));
    const previousPath = DatabaseStore._databasePath;
    DatabaseStore._databasePath = path.join(dir, 'edgehill.db');
    try {
      new Sqlite3(DatabaseStore._databasePath).close();
      const response = await DatabaseStore._executeInBackground('SELECT 1 AS result', []);
      expect(response.results).toEqual([{ result: 1 }]);
      expect(response.agentTime).toBeGreaterThan(-1);
      const agent = DatabaseStore._agent;
      const exited = once(agent, 'exit');
      agent.disconnect();
      let timer;
      try {
        const deadline = new Promise((resolve) => (timer = setTimeout(resolve, 1500, ['timeout'])));
        expect((await Promise.race([exited, deadline]))[0]).toBe(0);
      } finally {
        clearTimeout(timer);
        if (agent.exitCode === null && agent.signalCode === null) agent.kill();
      }
    } finally {
      DatabaseStore._databasePath = previousPath;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
