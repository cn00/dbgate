<script lang="ts">
  import { getConnectionInfo, useRestApiInfo } from '../utility/metadataLoaders';
  import openNewTab from '../utility/openNewTab';
  import LoadingInfo from '../elements/LoadingInfo.svelte';
  import ErrorInfo from '../elements/ErrorInfo.svelte';
  import SearchInput from '../elements/SearchInput.svelte';
  import SearchBoxWrapper from '../elements/SearchBoxWrapper.svelte';
  import CloseSearchButton from '../buttons/CloseSearchButton.svelte';
  import FontIcon from '../icons/FontIcon.svelte';
  import { chevronExpandIcon } from '../icons/expandIcons';
  import { parseODataMetadataDocument, type ODataMetadataDocument } from 'dbgate-rest';
  import { filterName, filterNameCompoud } from 'dbgate-tools';
  import { apiCall } from '../utility/api';
  import { _t } from '../translations';
  import { databaseObjectAppObjectSearchSettings, getDatabaseObjectAppObjectSearchSettings } from '../stores';
  import DropDownButton from '../buttons/DropDownButton.svelte';
  import TokenizedFilteredText from './TokenizedFilteredText.svelte';
  import contextMenu from '../utility/contextMenu';
  import createQuickExportMenu from '../utility/createQuickExportMenu';
  import { exportQuickExportFile } from '../utility/exportFileTools';
  import { openImportExportTab } from '../utility/importExportTools';
  import { extractShellConnectionHostable, extractShellHostConnection } from '../impexp/createImpExpScript';

  export let conid;
  export let isOData = false;
  export let server = '';

  let lastLoadKey = '';
  let filter = '';
  let expandedEntitySets: Record<string, boolean> = {};
  let selectedCategoryName = '';
  let fetchedMetadata: ODataMetadataDocument | null = null;
  let metadataLoading = false;
  let metadataError = '';
  let metadataConid = '';
  let lastDefinition: any = null;
  let metadataGeneration = 0;

  $: apiInfo = useRestApiInfo({ conid });
  $: if (conid !== metadataConid) {
    metadataConid = conid;
    fetchedMetadata = null;
    metadataError = '';
    metadataLoading = false;
    expandedEntitySets = {};
  }
  $: definition = $apiInfo?.errorMessage
    ? null
    : ($apiInfo?.categories
      ? $apiInfo
      : ($apiInfo?.definition?.categories
        ? $apiInfo.definition
        : ($apiInfo?.restApiDefinition || null)));
  $: loadingDefinition = $apiInfo === undefined;
  $: definitionError = $apiInfo?.errorMessage || '';

  $: if (definition !== lastDefinition) {
    lastDefinition = definition;
    fetchedMetadata = null;
    metadataError = '';
    metadataLoading = false;
    metadataGeneration += 1;
  }

  $: if (definition && lastLoadKey !== `${conid}:${JSON.stringify(definition)}`) {
    lastLoadKey = `${conid}:${JSON.stringify(definition)}`;
    selectedCategoryName = definition.categories?.[0]?.name || '';
  }

  $: if (!definition && lastLoadKey) {
    lastLoadKey = '';
    selectedCategoryName = '';
  }
  $: selectedCategory =
    definition?.categories?.find(category => category.name === selectedCategoryName) || null;
  $: metadata = fetchedMetadata || definition?.odataMetadata;
  $: searchingColumns = !!filter && ($databaseObjectAppObjectSearchSettings.columnName ||
    $databaseObjectAppObjectSearchSettings.columnDataType);
  $: if (
    isOData &&
    definition &&
    !metadataLoading &&
    !metadataError &&
    !fetchedMetadata &&
    (Object.keys(expandedEntitySets).some(name => expandedEntitySets[name] && !getEntitySetColumns(name, metadata).length) ||
      (searchingColumns && !Object.values(metadata?.entityTypes || {}).some(type => Array.isArray(type.properties))))
  ) {
    void loadMetadata();
  }
  $: entitySetEndpoints = getEntitySetEndpoints(definition);
  $: filteredEntitySets = entitySetEndpoints
    .map(item => ({ ...item, match: matchEntitySet(item, filter, $databaseObjectAppObjectSearchSettings, metadata) }))
    .filter(item => item.match !== 'none');

  function matchEntitySet(item, search, settings, document) {
    const main = settings.pureName ? [item.name] : [];
    const children = getEntitySetColumns(item.name, document).flatMap(property => [
      ...(settings.columnName ? [property.name] : []),
      ...(settings.columnDataType ? [property.type, mapEdmType(property.type)] : []),
    ]);
    return filterNameCompoud(search, main, children);
  }

  function createSearchMenu() {
    return [
      { label: _t('sqlObject.searchBy', { defaultMessage: 'Search by:' }), isBold: true, disabled: true },
      { label: _t('sqlObject.tableViewProcedureName', { defaultMessage: 'Table/view/procedure name' }), switchValue: 'pureName' },
      { label: _t('sqlObject.columnName', { defaultMessage: 'Column name' }), switchValue: 'columnName' },
      { label: _t('sqlObject.columnDataType', { defaultMessage: 'Column data type' }), switchValue: 'columnDataType' },
    ].map(item => ({
      ...item,
      switchStore: databaseObjectAppObjectSearchSettings,
      switchStoreGetter: getDatabaseObjectAppObjectSearchSettings,
    }));
  }

  function openEndpoint(endpoint: any) {
    if (isOData) {
      const entitySet = endpoint.name;
      openNewTab({
        title: entitySet,
        icon: 'img table',
        tabComponent: 'RestApiDataTab',
        props: {
          conid,
          entitySet,
          endpoint: endpoint.path,
        },
      });
      return;
    }

    openNewTab({
      title: `${String(endpoint.summary || endpoint.path).replace(/^\/+/, '')}`,
      icon: 'img api',
      tabComponent: 'RestApiTab',
      props: {
        conid,
        endpoint: endpoint.path,
        method: String(endpoint.method).toUpperCase(),
      },
    });
  }

  function getEntitySetEndpoints(apiDefinition: any) {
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

  function toggleEntitySet(entitySetName: string) {
    expandedEntitySets = {
      ...expandedEntitySets,
      [entitySetName]: !expandedEntitySets[entitySetName],
    };
    if (
      expandedEntitySets[entitySetName] &&
      !getEntitySetColumns(entitySetName, metadata).length &&
      !fetchedMetadata &&
      !metadataLoading
    ) {
      void loadMetadata();
    }
  }

  async function loadMetadata() {
    const requestConid = conid;
    const generation = metadataGeneration;
    metadataLoading = true;
    metadataError = '';
    try {
      const response = await apiCall('rest-connections/execute', {
        conid: requestConid,
        server: server || definition?.servers?.[0]?.url,
        endpoint: '/$metadata',
        method: 'GET',
        parameters: {},
      });
      if (requestConid !== conid || generation !== metadataGeneration) return;
      if (response?.errorMessage) throw new Error(response.errorMessage);
      if (typeof response?.data !== 'string') throw new Error('Invalid OData metadata response');
      const parsed = parseODataMetadataDocument(response.data);
      if (!Object.keys(parsed.entityTypes).length) throw new Error('No entity types found in OData metadata');
      if (!Object.values(parsed.entityTypes).some(type => Array.isArray(type.properties))) {
        throw new Error(
          _t('odata.metadataParserOutdated', {
            defaultMessage: 'The OData metadata parser is outdated. Rebuild dbgate-rest and restart the web application.',
          })
        );
      }
      fetchedMetadata = parsed;
    } catch (error: any) {
      if (requestConid === conid && generation === metadataGeneration) {
        metadataError = error?.message || 'Failed to load OData metadata';
      }
    } finally {
      if (requestConid === conid && generation === metadataGeneration) metadataLoading = false;
    }
  }

  function getEntitySetColumns(entitySetName: string, metadata: ODataMetadataDocument | null) {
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

  function mapEdmType(edmType: string) {
    if (/Int/i.test(edmType)) return 'int';
    if (/Decimal|Double|Single/i.test(edmType)) return 'decimal';
    if (/Boolean/i.test(edmType)) return 'boolean';
    if (/Date|Time/i.test(edmType)) return 'datetime';
    return edmType?.replace(/^Edm\./, '')?.toLowerCase() || 'string';
  }

  function endpointKey(endpoint: any) {
    return `${String(endpoint.method).toUpperCase()} ${endpoint.path}`;
  }

  function selectCategory(categoryName: string) {
    selectedCategoryName = categoryName;
  }

  function createEntitySetMenu(endpoint) {
    if (!isOData) return [];
    const exportMenu = createQuickExportMenu(
      format => async () => {
        const connection = await getConnectionInfo({ conid });
        const shell = extractShellConnectionHostable(connection, '_api_database_');
        exportQuickExportFile(
          endpoint.name,
          {
            functionName: 'restDataReader',
            props: {
              ...shell,
              conid,
              endpoint: endpoint.path,
              parameters: {},
              server,
            },
            hostConnection: extractShellHostConnection(connection, '_api_database_'),
          },
          format
        );
      },
      {
        onClick: async () => {
          if (!getEntitySetColumns(endpoint.name, metadata).length) await loadMetadata();
          openImportExportTab({
            sourceStorageType: 'rest',
            sourceConnectionId: conid,
            sourceDatabaseName: '_api_database_',
            sourceList: [endpoint.name],
            sourceRestEndpoint: endpoint.path,
            sourceRestColumns: getEntitySetColumns(endpoint.name, metadata).map(property => ({
              columnName: property.name,
              dataType: property.type,
            })),
            sourceRestParameters: {},
            sourceRestServer: server,
          });
        },
      },
      { tag: 'export' }
    );
    return [exportMenu].filter(Boolean);
  }
</script>

<div class="rest-api-widget" class:odata={isOData} data-testid="RestApiContentWidget_container">
  {#if loadingDefinition}
    <LoadingInfo message="Loading REST API definition..." wrapper />
  {:else if definitionError}
    <ErrorInfo message={definitionError} isSmall />
  {:else if !definition}
    <ErrorInfo message="REST API definition is not available" isSmall />
  {:else}
    {#if !isOData}
      <div class="categories" data-testid="RestApiContentWidget_categories">
        {#each definition.categories || [] as category (category.name)}
          <button
            type="button"
            class:selected={category.name === selectedCategoryName}
            data-testid={`RestApiContentWidget_category_${category.name}`}
            on:click={() => selectCategory(category.name)}
          >
            {category.name}
          </button>
        {/each}
      </div>

      {#if selectedCategory}
        <div class="endpoints" data-testid="RestApiContentWidget_endpoints">
          {#each selectedCategory.endpoints || [] as endpoint (endpointKey(endpoint))}
            <button
              type="button"
              class="legacy-endpoint"
              data-testid={`RestApiContentWidget_endpoint_${endpoint.method}_${endpoint.path}`}
              on:click={() => openEndpoint(endpoint)}
            >
              <span class="method method-{String(endpoint.method).toLowerCase()}">{endpoint.method}</span>
              <span class="endpoint-path" title={endpoint.summary || endpoint.path}>
                {endpoint.summary || endpoint.path}
              </span>
            </button>
          {/each}
        </div>
      {/if}
    {:else}
    <div class="search-header">
      <SearchBoxWrapper {filter}>
        <SearchInput
          placeholder={_t('sqlObject.search.placeholder', { defaultMessage: 'Search in tables, views, procedures' })}
          bind:value={filter}
          data-testid="RestApiContentWidget_search"
        />
        <CloseSearchButton bind:filter />
        <DropDownButton
          icon={filter ? 'img filter-active' : 'icon filter'}
          menu={createSearchMenu}
          narrow={false}
          data-testid="RestApiContentWidget_searchMenuDropDown"
        />
      </SearchBoxWrapper>
    </div>

    <div class="object-group" data-testid="RestApiContentWidget_entitySets">
      {#if searchingColumns && metadataLoading}
        <LoadingInfo message={_t('sqlObject.loadingStructure', { defaultMessage: 'Loading database structure' })} />
      {:else if searchingColumns && metadataError}
        <ErrorInfo message={metadataError} isSmall />
      {/if}
      <div class="group-title">
        {_t('dbObject.tables', { defaultMessage: 'Tables' })} ({filteredEntitySets.length})
      </div>

      {#each filteredEntitySets as endpoint (endpoint.name)}
        <div class="entity-set">
          <div class="entity-set-row">
            <button
              type="button"
              class="expand-icon"
              aria-label={_t('common.expand', { defaultMessage: 'Expand' })}
              aria-expanded={!!expandedEntitySets[endpoint.name]}
              data-testid={`RestApiContentWidget_expand_${endpoint.name}`}
              on:click|stopPropagation={() => toggleEntitySet(endpoint.name)}
            >
              <FontIcon icon={chevronExpandIcon(expandedEntitySets[endpoint.name])} />
            </button>
            <button
              type="button"
              class="entity-set-main"
              use:contextMenu={createEntitySetMenu(endpoint)}
              data-testid={`RestApiContentWidget_entitySet_${endpoint.name}`}
              on:click={() => openEndpoint(endpoint)}
            >
              <FontIcon icon="img table" />
              <span class="entity-set-name" title={endpoint.summary || endpoint.name}>
                <TokenizedFilteredText text={endpoint.name} {filter} />
              </span>
            </button>
          </div>

          {#if expandedEntitySets[endpoint.name] || (filter && endpoint.match === 'child')}
            <div class="columns" data-testid={`RestApiContentWidget_columns_${endpoint.name}`}>
              {#if metadataLoading}
                <LoadingInfo message={_t('sqlObject.loadingStructure', { defaultMessage: 'Loading database structure' })} />
              {:else if metadataError}
                <ErrorInfo message={metadataError} isSmall />
              {:else if !getEntitySetColumns(endpoint.name, metadata).length}
                <ErrorInfo message={_t('odata.columnsUnavailable', { defaultMessage: 'Column metadata is not available' })} isSmall />
              {:else}
                {#each getEntitySetColumns(endpoint.name, metadata).filter(property =>
                  endpoint.match !== 'child' || filterName(filter,
                    $databaseObjectAppObjectSearchSettings.columnName ? property.name : '',
                    $databaseObjectAppObjectSearchSettings.columnDataType ? property.type : '',
                    $databaseObjectAppObjectSearchSettings.columnDataType ? mapEdmType(property.type) : '')
                ) as property (property.name)}
                  <div class="column" data-testid={`RestApiContentWidget_column_${endpoint.name}_${property.name}`}>
                    <FontIcon icon="icon column" />
                    <span class="column-name">
                      <TokenizedFilteredText text={property.name} filter={$databaseObjectAppObjectSearchSettings.columnName ? filter : ''} />
                    </span>
                    <span class="column-type">
                      <TokenizedFilteredText text={mapEdmType(property.type)} filter={$databaseObjectAppObjectSearchSettings.columnDataType ? filter : ''} />
                    </span>
                  </div>
                {/each}
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>
    {/if}
  {/if}
</div>

<style>
  .rest-api-widget {
    height: 100%;
    overflow: auto;
  }

  .rest-api-widget.odata {
    display: flex;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
  }

  .search-header {
    flex-shrink: 0;
  }

  .categories,
  .endpoints {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .categories {
    margin-bottom: 8px;
  }

  .categories button,
  .legacy-endpoint {
    width: 100%;
    border: 0;
    border-radius: var(--dim-radius-md);
    padding: 7px 8px;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
    font-family: inherit;
  }

  .categories button:hover,
  .legacy-endpoint:hover,
  .categories button.selected {
    background: var(--theme-table-row-hover-background);
  }

  .legacy-endpoint {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .endpoint-path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .method {
    display: inline-block;
    min-width: 52px;
    font-size: 11px;
    font-weight: 700;
  }

  .object-group {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 4px 0;
  }

  .group-title {
    height: 28px;
    display: flex;
    align-items: center;
    padding: 0 8px;
    font-weight: 600;
  }

  .entity-set-row {
    width: 100%;
    height: 28px;
    display: flex;
    align-items: center;
    padding: 0 4px;
  }

  .expand-icon {
    width: 24px;
    height: 28px;
    border: 0;
    padding: 0;
    background: transparent;
    color: inherit;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .expand-icon:hover,
  .entity-set-main:hover {
    background: var(--theme-table-row-hover-background);
  }

  .entity-set-main {
    flex: 1;
    height: 28px;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    border: 0;
    padding: 0 4px;
    background: transparent;
    color: inherit;
    cursor: pointer;
    text-align: left;
    font-family: inherit;
  }

  .entity-set-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .columns {
    margin-left: 30px;
  }

  .column {
    height: 24px;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 0 8px;
  }

  .column-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .column-type {
    margin-left: 4px;
    color: var(--theme-generic-grayed-foreground);
    font-size: 11px;
  }
</style>
