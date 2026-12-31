const { Readable } = require('stream');
const { isODataSkipUnsupported } = require('dbgate-rest');

async function* readRestPages({
  connection,
  conid = undefined,
  endpoint,
  method = 'GET',
  parameters = {},
  server = undefined,
  loadDefinition = undefined,
  executeRequest = undefined,
}) {
  const connectionId = conid || connection?._id;
  if (!connectionId) {
    throw new Error('DBGM-00000 REST data reader requires a connection id');
  }

  yield { __isStreamHeader: true, __isDynamicStructure: true };

  if (!loadDefinition || !executeRequest) {
    const restConnections = require('../controllers/restConnections');
    loadDefinition = loadDefinition || (args => restConnections.getApiInfo(args));
    executeRequest = executeRequest || (args => restConnections.execute(args));
  }

  const pageSize = 5000;
  const definition = await loadDefinition({ conid: connectionId });
  const resolvedServer = server || definition?.servers?.[0]?.url;
  const skipUnsupported = isODataSkipUnsupported(resolvedServer || '');
  let offset = 0;
  let nextLink = null;

  while (true) {
    const pageParameters = nextLink
      ? {
          '$nextLink': nextLink,
          ...(skipUnsupported ? { '$maxPageSize': pageSize } : {}),
        }
      : {
          ...parameters,
          ...(skipUnsupported
            ? { '$maxPageSize': pageSize }
            : { '$top': pageSize, '$skip': offset }),
        };

    const response = await executeRequest({
      conid: connectionId,
      method,
      endpoint,
      parameters: pageParameters,
      server: resolvedServer,
    });
    const data = response?.data ?? response;
    const page = Array.isArray(data) ? data : (Array.isArray(data?.value) ? data.value : []);

    for (const row of page) {
      yield row;
    }

    nextLink = typeof data?.['@odata.nextLink'] === 'string' ? data['@odata.nextLink'] : null;
    if (nextLink) continue;
    if (skipUnsupported || page.length < pageSize) break;
    offset += page.length;
  }
}

async function restDataReader(options) {
  return Readable.from(readRestPages(options), { objectMode: true });
}

module.exports = restDataReader;
