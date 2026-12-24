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
});
