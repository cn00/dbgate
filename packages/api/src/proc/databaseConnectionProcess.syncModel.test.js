jest.mock('../utility/childProcessChecker', () => jest.fn());
jest.mock('../utility/requireEngineDriver', () => jest.fn());
jest.mock('../utility/connectUtility', () => ({ connectUtility: jest.fn() }));
jest.mock('../utility/processComm', () => ({ handleProcessCommunication: jest.fn(() => false) }));
jest.mock('../shell', () => ({}));
jest.mock('../shell/requirePlugin', () => jest.fn());
jest.mock('../shell/generateDeploySql', () => jest.fn());
jest.mock('../utility/handleQueryStream', () => ({}));
jest.mock('../utility/queryResultMetadata', () => ({}));
jest.mock('../utility/serverChatQuery', () => ({}));
jest.mock('../utility/directories', () => ({ rundir: jest.fn() }));
jest.mock('dbgate-datalib', () => ({}));
jest.mock('dbgate-sqltree', () => ({}));

const tick = () => new Promise(resolve => setImmediate(resolve));

function deferred() {
  let resolve;
  const promise = new Promise(r => {
    resolve = r;
  });
  return { promise, resolve };
}

test.each([false, true])('queues early refreshes until connection and initial analysis (cached=%s)', async cached => {
  jest.resetModules();
  const connect = deferred();
  const version = deferred();
  const initialAnalysis = deferred();
  const dbhan = { client: {} };
  const driver = {
    getVersion: jest.fn(() => version.promise),
    analyseFull: jest.fn(() => (cached ? Promise.resolve({ tables: [] }) : initialAnalysis.promise)),
    analyseIncremental: jest.fn(() => initialAnalysis.promise),
  };
  require('../utility/requireEngineDriver').mockReturnValue(driver);
  require('../utility/connectUtility').connectUtility.mockReturnValue(connect.promise);

  let onMessage;
  const originalSend = process.send;
  process.send = jest.fn();
  const onSpy = jest.spyOn(process, 'on').mockImplementation((event, listener) => {
    if (event === 'message') onMessage = listener;
    return process;
  });
  const intervalSpy = jest.spyOn(global, 'setInterval').mockReturnValue(0);
  try {
    require('./databaseConnectionProcess').start();
    const connecting = onMessage({
      msgtype: 'connect',
      connection: { engine: 'duckdb@dbgate-plugin-duckdb' },
      structure: cached ? { tables: [] } : null,
      globalSettings: { 'connection.autoRefresh': true },
    });
    await tick();
    await onMessage({ msgtype: 'syncModel', isFullRefresh: false });
    await onMessage({ msgtype: 'syncModel', isFullRefresh: true });
    expect(driver.analyseFull).not.toHaveBeenCalled();
    expect(driver.analyseIncremental).not.toHaveBeenCalled();

    connect.resolve(dbhan);
    await tick();
    await onMessage({ msgtype: 'syncModel', isFullRefresh: false });
    expect(driver.analyseFull).not.toHaveBeenCalled();
    expect(driver.analyseIncremental).not.toHaveBeenCalled();

    version.resolve({ version: 'test' });
    await connecting;
    expect(cached ? driver.analyseIncremental : driver.analyseFull).toHaveBeenCalledTimes(1);
    expect(cached ? driver.analyseIncremental : driver.analyseFull).toHaveBeenCalledWith(
      dbhan,
      cached ? { tables: [] } : { version: 'test' },
      ...(cached ? [{ version: 'test' }] : [])
    );
    intervalSpy.mock.calls[1][0]();
    expect(driver.analyseIncremental).toHaveBeenCalledTimes(cached ? 1 : 0);
    await onMessage({ msgtype: 'syncModel', isFullRefresh: false });

    if (!cached) driver.analyseFull.mockResolvedValue({ tables: [] });
    initialAnalysis.resolve({ tables: [] });
    await tick();
    expect(driver.analyseFull).toHaveBeenCalledTimes(cached ? 1 : 2);
    expect(driver.analyseIncremental).toHaveBeenCalledTimes(cached ? 1 : 0);
    expect(driver.analyseFull).toHaveBeenLastCalledWith(dbhan, { version: 'test' });
  } finally {
    onSpy.mockRestore();
    intervalSpy.mockRestore();
    process.send = originalSend;
  }
});
