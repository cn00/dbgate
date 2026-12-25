const { executeODataApiEndpoint, isODataSkipUnsupported } = require('./restApiExecutor');

function createDefinition() {
  return {
    categories: [
      {
        name: 'EntitySet',
        endpoints: [
          {
            method: 'GET',
            path: '/customers',
            parameters: [
              {
                name: 'company',
                in: 'query',
                dataType: 'string',
                required: true,
              },
            ],
          },
          {
            method: 'GET',
            path: '/$metadata',
            parameters: [],
          },
        ],
      },
    ],
  };
}

test('adds OData system query options from parameterValues', async () => {
  const calls = [];
  const axios = async args => {
    calls.push(args);
    return { status: 200, data: {} };
  };

  await executeODataApiEndpoint(
    createDefinition(),
    '/customers',
    'GET',
    {
      company: '123',
      '$top': 50,
      '$skip': '10',
      '$count': true,
      '$select': ['id', 'displayName'],
      '$orderby': 'displayName asc',
      '$filter': 'displayName ne null',
      '$search': 'dino',
      '$expand': 'addresses',
      '$format': 'application/json',
    },
    'https://example.test/odata',
    null,
    axios
  );

  expect(calls).toHaveLength(1);
  const requestUrl = String(calls[0].url);
  const parsed = new URL(requestUrl);

  expect(parsed.pathname).toBe('/odata/customers');
  expect(parsed.searchParams.get('company')).toBe('123');
  expect(parsed.searchParams.get('$top')).toBe('50');
  expect(parsed.searchParams.get('$skip')).toBe('10');
  expect(parsed.searchParams.get('$count')).toBe('true');
  expect(parsed.searchParams.get('$select')).toBe('id,displayName');
  expect(parsed.searchParams.get('$orderby')).toBe('displayName asc');
  expect(parsed.searchParams.get('$filter')).toBe('displayName ne null');
  expect(parsed.searchParams.get('$search')).toBe('dino');
  expect(parsed.searchParams.get('$expand')).toBe('addresses');
  expect(parsed.searchParams.get('$format')).toBe('application/json');
});

test('accepts non-dollar aliases and ignores invalid system option values', async () => {
  const calls = [];
  const axios = async args => {
    calls.push(args);
    return { status: 200, data: {} };
  };

  await executeODataApiEndpoint(
    createDefinition(),
    '/customers',
    'GET',
    {
      company: '123',
      top: 'abc',
      skip: -1,
      count: 'yes',
      select: ['id'],
      filter: 'id ne null',
    },
    'https://example.test/odata',
    null,
    axios
  );

  expect(calls).toHaveLength(1);
  const parsed = new URL(String(calls[0].url));
  expect(parsed.searchParams.get('$top')).toBeNull();
  expect(parsed.searchParams.get('$skip')).toBeNull();
  expect(parsed.searchParams.get('$count')).toBeNull();
  expect(parsed.searchParams.get('$select')).toBe('id');
  expect(parsed.searchParams.get('$filter')).toBe('id ne null');
});

test('omits zero skip for Dynamics-compatible first-page requests', async () => {
  const calls = [];
  const axios = async args => {
    calls.push(args);
    return { status: 200, data: {} };
  };

  await executeODataApiEndpoint(
    createDefinition(),
    '/customers',
    'GET',
    {
      company: '123',
      '$top': 2,
      '$skip': 0,
      '$filter': "company eq 'RADAR'",
    },
    'https://example.test/odata',
    null,
    axios
  );

  const parsed = new URL(String(calls[0].url));
  expect(parsed.searchParams.get('$top')).toBe('2');
  expect(parsed.searchParams.get('$skip')).toBeNull();
  expect(parsed.searchParams.get('$filter')).toBe("company eq 'RADAR'");
});

test('uses the OData nextLink for continuation pages', async () => {
  const calls = [];
  const axios = async args => {
    calls.push(args);
    return { status: 200, data: {} };
  };

  await executeODataApiEndpoint(
    createDefinition(),
    '/customers',
    'GET',
    {
      '$nextLink': 'https://example.test/odata/customers?$skiptoken=opaque%2Bvalue&$top=2',
      '$top': 50,
      '$skip': 50,
      '$filter': 'ignored eq true',
    },
    'https://example.test/odata',
    null,
    axios
  );

  expect(calls).toHaveLength(1);
  const parsed = new URL(String(calls[0].url));
  expect(parsed.pathname).toBe('/odata/customers');
  expect(parsed.searchParams.get('$skiptoken')).toBe('opaque+value');
  expect(parsed.searchParams.get('$top')).toBe('2');
  expect(parsed.searchParams.get('$skip')).toBeNull();
  expect(parsed.searchParams.get('$filter')).toBeNull();
});

test('detects Dataverse services which do not support skip', () => {
  expect(isODataSkipUnsupported('https://philips-combined-uat.crm.dynamics.cn/api/data/v9.2/')).toBe(true);
  expect(isODataSkipUnsupported('https://example.crm4.dynamics.com/api/data/v9.2/')).toBe(true);
  expect(isODataSkipUnsupported('https://example.test/odata/')).toBe(false);
});

test('uses Dataverse max page size preference instead of top and skip', async () => {
  const calls = [];
  const axios = async args => {
    calls.push(args);
    return { status: 200, data: {} };
  };

  await executeODataApiEndpoint(
    createDefinition(),
    '/customers',
    'GET',
    {
      '$maxPageSize': 100,
      '$top': 100,
      '$skip': 0,
      '$filter': "name eq 'A'",
    },
    'https://example.crm4.dynamics.com/api/data/v9.2/',
    null,
    axios
  );

  const parsed = new URL(String(calls[0].url));
  expect(parsed.searchParams.get('$filter')).toBe("name eq 'A'");
  expect(parsed.searchParams.get('$top')).toBeNull();
  expect(parsed.searchParams.get('$skip')).toBeNull();
  expect(calls[0].headers.Prefer).toBe('odata.maxpagesize=100');
});

test('keeps nextLink request options unchanged for Dataverse continuation pages', async () => {
  const calls = [];
  const axios = async args => {
    calls.push(args);
    return { status: 200, data: {} };
  };
  const nextLink =
    'https://example.crm4.dynamics.com/api/data/v9.2/customers?$skiptoken=opaque%2Bvalue&$select=id';

  await executeODataApiEndpoint(
    createDefinition(),
    '/customers',
    'GET',
    { '$nextLink': nextLink, '$maxPageSize': 100 },
    'https://example.crm4.dynamics.com/api/data/v9.2/',
    null,
    axios
  );

  expect(String(calls[0].url)).toBe(nextLink);
  expect(calls[0].headers.Prefer).toBe('odata.maxpagesize=100');
});

test('does not add OData system query options to $metadata endpoint', async () => {
  const calls = [];
  const axios = async args => {
    calls.push(args);
    return { status: 200, data: {} };
  };

  await executeODataApiEndpoint(
    createDefinition(),
    '/$metadata',
    'GET',
    {
      '$top': 10,
      '$count': true,
    },
    'https://example.test/odata',
    null,
    axios
  );

  expect(calls).toHaveLength(1);
  const parsed = new URL(String(calls[0].url));
  expect(parsed.pathname).toBe('/odata/$metadata');
  expect(parsed.search).toBe('');
});
