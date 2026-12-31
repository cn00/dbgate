const restConnections = require('./restConnections');
const { validateRouteAccess } = require('../utility/routeAccess');

describe('REST connection route access', () => {
  test('all REST connection actions have valid access declarations', () => {
    for (const key of Object.keys(restConnections)) {
      if (!key.endsWith('_meta')) continue;

      const action = key.slice(0, -'_meta'.length);
      expect(validateRouteAccess(restConnections[`${action}_access`])).toBe(true);
    }
  });
});

describe('REST Axios response serialization', () => {
  test('returns only JSON-safe response fields', () => {
    const response = restConnections.serializeAxiosResponse({
      status: 200,
      statusText: 'OK',
      headers: {
        toJSON: () => ({ 'content-type': 'application/json' }),
      },
      data: { value: [{ id: 1 }] },
      request: { agent: { sockets: {} } },
    });

    expect(response).toEqual({
      status: 200,
      statusText: 'OK',
      headers: { 'content-type': 'application/json' },
      data: { value: [{ id: 1 }] },
    });
  });

  test('formats OData service errors with status, code and message', () => {
    expect(
      restConnections.formatRestRequestError({
        message: 'Request failed with status code 400',
        response: {
          status: 400,
          data: {
            error: {
              code: '0x80060888',
              message: 'Skip Clause is not supported in CRM',
            },
          },
        },
      })
    ).toBe('DBGM-00000 HTTP 400 (0x80060888) Skip Clause is not supported in CRM');
  });
});

test('REST export initializes the local connection store before lookup in a fresh runner', async () => {
  const connections = require('./connections');
  const init = jest.spyOn(connections, '_init').mockResolvedValue(undefined);
  const lookup = jest.spyOn(connections, 'getCore').mockResolvedValue(null);
  try {
    await expect(restConnections.getApiInfo({ conid: 'missing' })).rejects.toThrow('not found');
    expect(init.mock.invocationCallOrder[0]).toBeLessThan(lookup.mock.invocationCallOrder[0]);
  } finally {
    init.mockRestore();
    lookup.mockRestore();
  }
});
