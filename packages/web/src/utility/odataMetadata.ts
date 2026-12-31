import { parseODataMetadataDocument, type ODataMetadataDocument } from 'dbgate-rest';
import { apiCall } from './api';
import { getRestApiInfo } from './metadataLoaders';

export function getEntitySetEndpoints(info: any) {
  const apiDefinition = info?.categories ? info : info?.definition || info?.restApiDefinition;
  if (!apiDefinition) return [];
  const endpoints = (apiDefinition.categories || [])
    .filter(category => String(category.name).toLowerCase() === 'entityset')
    .flatMap(category => category.endpoints || [])
    .filter(endpoint => String(endpoint.method).toUpperCase() === 'GET');

  const seen = new Set<string>();
  return endpoints.filter(endpoint => {
    const name = String(endpoint.summary || endpoint.path).replace(/^\/+/, '');
    if (!name || seen.has(name)) return false;
    seen.add(name);
    return true;
  }).map(endpoint => ({
    ...endpoint,
    name: String(endpoint.summary || endpoint.path).replace(/^\/+/, ''),
  }));
}

export function isOriginalEntitySet(values, name: string) {
  return name === (values.sourceRestEntitySet || values.sourceRestEndpoint?.replace(/^\/+/, ''));
}

export function getEntitySetColumns(entitySetName: string, metadata: ODataMetadataDocument | null) {
  const entitySets = metadata?.entitySets || {};
  const entityTypes = metadata?.entityTypes || {};
  const entitySet = entitySets[entitySetName];
  const entityTypeReference = String(entitySet?.entityType || entitySetName).toLowerCase();
  let entityType = entityTypes[entitySet?.entityType];
  if (!entityType) {
    entityType = Object.values(entityTypes).find((item: any) =>
      String(item.fullTypeName).toLowerCase() === entityTypeReference ||
      String(item.typeName).toLowerCase() === entityTypeReference.split('.').pop()
    );
  }
  return entityType?.properties || [];
}

export async function fetchODataMetadata(conid: string, server: string) {
  const response = await apiCall('rest-connections/execute', {
    conid,
    server,
    endpoint: '/$metadata',
    method: 'GET',
    parameters: {},
  });
  if (response?.errorMessage) throw new Error(response.errorMessage);
  if (typeof response?.data !== 'string') throw new Error('DBGM-00000 Invalid OData metadata response');
  return parseODataMetadataDocument(response.data);
}

export async function getExportSourceColumns(values, entitySetName: string) {
  const { sourceConnectionId: conid, sourceRestServer, sourceRestColumns } = values;
  const info = await getRestApiInfo({ conid });
  const definition = info?.odataMetadata ? info : info?.definition || info?.restApiDefinition || info;
  let properties = getEntitySetColumns(entitySetName, definition?.odataMetadata);
  if (!properties.length) {
    // Older tabs may lack a snapshot. The tree can also have loaded EDMX separately.
    if (sourceRestColumns?.length && isOriginalEntitySet(values, entitySetName)) return sourceRestColumns;
    const metadata = await fetchODataMetadata(conid, sourceRestServer || definition?.servers?.[0]?.url);
    properties = getEntitySetColumns(entitySetName, metadata);
  }
  return properties.map(property => ({ columnName: property.name, dataType: property.type }));
}
