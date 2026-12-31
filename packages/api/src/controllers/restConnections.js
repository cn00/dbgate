const connections = require('./connections');
const requireEngineDriver = require('../utility/requireEngineDriver');
const { connectUtility, getRestAuthFromConnection } = require('../utility/connectUtility');
const {
  analyseOpenApiDefinition,
  analyseODataDefinition,
  buildRestAuthHeaders,
  executeRestApiEndpointOpenApi,
  executeODataApiEndpoint,
} = require('dbgate-rest');

async function connectRestConnection(conid) {
  // Standalone export runners load this controller without the API startup sequence.
  if (!connections.datastore && !connections.portalConnections) await connections._init();
  const connection = await connections.getCore({ conid });
  if (!connection) {
    throw new Error(`DBGM-00000 REST connection "${conid}" not found`);
  }

  const driver = requireEngineDriver(connection);
  if (!driver?.databaseEngineTypes?.includes('rest')) {
    throw new Error(`DBGM-00000 Connection "${conid}" is not a REST connection`);
  }

  const connectionWithAuth = {
    ...connection,
    restAuth: getRestAuthFromConnection(connection),
  };

  return connectUtility(driver, connectionWithAuth, 'app');
}

function normalizeODataMetadataUrl(serviceUrl) {
  const normalized = String(serviceUrl || '').trim().replace(/\/+$/, '');
  return `${normalized}/$metadata`;
}

async function loadODataApiInfo(dbhan) {
  const serviceUrl = String(dbhan?.connection?.apiServerUrl1 || '').trim();
  if (!serviceUrl) {
    throw new Error('DBGM-00000 OData service URL is not configured');
  }

  const auth = dbhan?.connection?.restAuth || null;
  const headers = buildRestAuthHeaders(auth);
  const serviceResponse = await dbhan.axios.get(serviceUrl, {
    headers: { Accept: 'application/json', ...headers },
  });
  const serviceDocument = serviceResponse?.data;
  if (!serviceDocument || typeof serviceDocument !== 'object') {
    throw new Error('DBGM-00000 OData service document is empty or invalid');
  }

  const metadataUrl = normalizeODataMetadataUrl(serviceUrl);
  const metadataResponse = await dbhan.axios.get(metadataUrl, {
    headers: { Accept: 'application/xml', ...headers },
    responseType: 'text',
  });
  const metadataXml =
    typeof metadataResponse?.data === 'string'
      ? metadataResponse.data
      : typeof metadataResponse?.data === 'object'
        ? JSON.stringify(metadataResponse.data)
        : '';

  return analyseODataDefinition(serviceDocument, serviceUrl, metadataXml);
}

async function loadOpenApiInfo(dbhan) {
  const definitionUrl = String(dbhan?.connection?.apiServerUrl1 || '').trim();
  if (!definitionUrl) {
    throw new Error('DBGM-00000 API definition URL is not configured');
  }

  const headers = buildRestAuthHeaders(dbhan?.connection?.restAuth || null);
  const response = await dbhan.axios.get(definitionUrl, { headers });
  const content = response?.data;
  let definition = content;
  if (typeof content === 'string') {
    try {
      definition = JSON.parse(content);
    } catch {
      const yaml = require('js-yaml');
      definition = yaml.load(content);
    }
  }

  return analyseOpenApiDefinition(definition);
}

function serializeAxiosResponse(response) {
  if (!response) return null;

  const headers =
    typeof response.headers?.toJSON === 'function'
      ? response.headers.toJSON()
      : response.headers || {};

  return {
    status: response.status,
    statusText: response.statusText,
    headers,
    data: response.data,
  };
}

function formatRestRequestError(error) {
  const response = error?.response;
  const body = response?.data;
  const remoteError = body?.error;
  const remoteMessage =
    typeof remoteError?.message === 'string'
      ? remoteError.message
      : typeof body?.message === 'string'
        ? body.message
        : typeof body === 'string'
          ? body
          : '';
  const remoteCode =
    typeof remoteError?.code === 'string' || typeof remoteError?.code === 'number'
      ? String(remoteError.code)
      : '';
  const status =
    typeof response?.status === 'number'
      ? `HTTP ${response.status}`
      : '';

  const detail = [
    status,
    remoteCode && `(${remoteCode})`,
    remoteMessage,
  ].filter(Boolean).join(' ');

  return detail ? `DBGM-00000 ${detail}` : `DBGM-00000 ${error?.message || 'REST request failed'}`;
}

module.exports = {
  serializeAxiosResponse,
  formatRestRequestError,
  disconnect_access: { connection: 'conid' },
  disconnect_meta: true,
  async disconnect({ conid }, req) {
    return null;
  },

  getApiInfo_access: { connection: 'conid' },
  getApiInfo_meta: true,
  async getApiInfo({ conid }, req) {
    const dbhan = await connectRestConnection(conid);
    const engine = String(dbhan?.connection?.engine || '');

    if (engine === 'odata@rest') {
      return loadODataApiInfo(dbhan);
    }
    if (engine === 'openapi@rest') {
      return loadOpenApiInfo(dbhan);
    }
    throw new Error(`DBGM-00000 REST API definition is not supported for engine "${engine}"`);
  },

  restStatus_access: 'user',
  restStatus_meta: true,
  async restStatus() {
    return { state: 'ok' };
  },

  ping_access: 'user',
  ping_meta: true,
  async ping({ conidArray, strmid }) {
    return null;
  },

  refresh_access: { connection: 'conid' },
  refresh_meta: true,
  async refresh({ conid, keepOpen }, req) {
    return this.getApiInfo({ conid }, req);
  },

  testConnection_access: { connection: 'conid' },
  testConnection_meta: true,
  async testConnection({ conid }, req) {
    await connectRestConnection(conid);
    return { state: 'ok' };
  },

  execute_access: { connection: 'conid' },
  execute_meta: true,
  async execute({ conid, method, endpoint, parameters, server }, req) {
    const dbhan = await connectRestConnection(conid);
    const engine = String(dbhan?.connection?.engine || '');
    const auth = dbhan?.connection?.restAuth || null;
    const targetServer = String(server || dbhan?.connection?.apiServerUrl1 || '').trim();
    const definition =
      engine === 'odata@rest'
        ? await loadODataApiInfo(dbhan)
        : engine === 'openapi@rest'
          ? await loadOpenApiInfo(dbhan)
          : null;

    if (!definition) {
      throw new Error(`DBGM-00000 REST endpoint execution is not supported for engine "${engine}"`);
    }

    try {
      if (engine === 'odata@rest') {
        const response = await executeODataApiEndpoint(
          definition,
          endpoint,
          method,
          parameters || {},
          targetServer,
          auth,
          dbhan.axios
        );
        return serializeAxiosResponse(response);
      }

      const response = await executeRestApiEndpointOpenApi(
        definition,
        endpoint,
        method,
        parameters || {},
        targetServer,
        auth,
        dbhan.axios
      );
      return serializeAxiosResponse(response);
    } catch (error) {
      throw new Error(formatRestRequestError(error));
    }
  },

  apiQuery_access: { connection: 'conid' },
  apiQuery_meta: true,
  async apiQuery({ conid, server, query, variables }, req) {
    const dbhan = await connectRestConnection(conid);
    const engine = String(dbhan?.connection?.engine || '');
    if (engine !== 'graphql@rest') {
      throw new Error(`DBGM-00000 GraphQL execution is not supported for engine "${engine}"`);
    }

    const auth = dbhan?.connection?.restAuth || null;
    const targetServer = String(server || dbhan?.connection?.apiServerUrl1 || '').trim();
    const response = await dbhan.axios.post(
      targetServer,
      { query, variables },
      { headers: buildRestAuthHeaders(auth) }
    );
    return serializeAxiosResponse(response);
  },
};
