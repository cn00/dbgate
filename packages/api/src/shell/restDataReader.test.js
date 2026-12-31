const restDataReader = require('./restDataReader');

async function readAll(stream) {
  const rows = [];
  for await (const row of stream) rows.push(row);
  return rows;
}

test('reads all REST/OData pages through nextLink', async () => {
  const loadDefinition = jest.fn().mockResolvedValue({
    servers: [{ url: 'https://example.crm4.dynamics.com/api/data/v9.2/' }],
  });
  const executeRequest = jest
    .fn()
    .mockResolvedValueOnce({
      data: {
        value: [{ id: 1 }],
        '@odata.nextLink': 'https://example.crm4.dynamics.com/api/data/v9.2/items?$skiptoken=page2',
      },
    })
    .mockResolvedValueOnce({
      data: { value: [{ id: 2 }] },
    });

  const reader = await restDataReader({
    connection: { _id: 'rest1' },
    conid: 'rest1',
    endpoint: '/items',
    parameters: { '$filter': "name eq 'A'" },
    loadDefinition,
    executeRequest,
  });
  const rows = await readAll(reader);

  expect(rows).toEqual([
    { __isStreamHeader: true, __isDynamicStructure: true },
    { id: 1 },
    { id: 2 },
  ]);
  expect(executeRequest).toHaveBeenNthCalledWith(1, {
    conid: 'rest1',
    method: 'GET',
    endpoint: '/items',
    server: 'https://example.crm4.dynamics.com/api/data/v9.2/',
    parameters: {
      '$filter': "name eq 'A'",
      '$maxPageSize': 5000,
    },
  });
  expect(executeRequest).toHaveBeenNthCalledWith(2, {
    conid: 'rest1',
    method: 'GET',
    endpoint: '/items',
    server: 'https://example.crm4.dynamics.com/api/data/v9.2/',
    parameters: {
      '$nextLink': 'https://example.crm4.dynamics.com/api/data/v9.2/items?$skiptoken=page2',
      '$maxPageSize': 5000,
    },
  });
});
