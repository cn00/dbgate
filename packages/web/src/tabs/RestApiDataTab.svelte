<script lang="ts" context="module">
  export const matchingProps = ['conid', 'entitySet', 'endpoint'];
</script>

<script lang="ts">
  import { writable } from 'svelte/store';
  import { createGridCache, createGridConfig, FreeTableGridDisplay } from 'dbgate-datalib';
  import { useConnectionInfo, useRestApiInfo } from '../utility/metadataLoaders';
  import { apiCall } from '../utility/api';
  import { getIntSettingsValue } from '../settings/settingsTools';
  import DataGrid from '../datagrid/DataGrid.svelte';
  import ArrayDataGridCore from '../datagrid/ArrayDataGridCore.svelte';
  import LoadingInfo from '../elements/LoadingInfo.svelte';

  export let conid;
  export let entitySet = '';
  export let endpoint = '';
  export let tabid;

  let rows: any[] = [];
  let isLoading = false;
  let isLoadedAll = false;
  let loadError: string | null = null;
  let loadedKey = '';
  const config = writable(createGridConfig());
  const cache = writable(createGridCache());

  $: connection = useConnectionInfo({ conid });
  $: apiInfo = useRestApiInfo({ conid });
  $: definition = $apiInfo?.odataMetadata
    ? $apiInfo
    : ($apiInfo?.definition?.odataMetadata
      ? $apiInfo.definition
      : ($apiInfo?.categories
        ? $apiInfo
        : ($apiInfo?.restApiDefinition || null)));
  $: server =
    $connection?.apiServerUrl2 ||
    $connection?.apiServerUrl1 ||
    definition?.servers?.[0]?.url ||
    '';

  $: entityType = getEntityType(definition?.odataMetadata, entitySet);
  $: structure = buildTableStructure(entitySet, entityType, rows);
  $: model = { structure, rows };
  $: display = new FreeTableGridDisplay(model, $config, config.update, $cache, cache.update, { filterable: true });
  $: if ($config.hiddenColumns?.length > 0) {
    config.update(cfg => ({ ...cfg, hiddenColumns: [] }));
  }
  $: if (server && loadedKey !== `${conid}:${server}:${endpoint}`) {
    loadedKey = `${conid}:${server}:${endpoint}`;
    rows = [];
    isLoadedAll = false;
    void resetAndLoad();
  }

  function getResponseData(response: any) {
    if (response?.data !== undefined) return response.data;
    return response;
  }

  async function loadNextPage() {
    if (!server || isLoading || isLoadedAll) return;
    isLoading = true;
    loadError = null;
    const pageSize = getIntSettingsValue('dataGrid.pageSize', 100, 5, 50000);

    try {
      const response = await apiCall('rest-connections/execute', {
        conid,
        server,
        endpoint,
        method: 'GET',
        parameters: {
          '$top': pageSize,
          '$skip': rows.length,
        },
      });
      if (response?.errorMessage) throw new Error(response.errorMessage);

      const data = getResponseData(response);
      const nextRows = Array.isArray(data) ? data : (Array.isArray(data?.value) ? data.value : []);
      rows = [...rows, ...nextRows];
      isLoadedAll = nextRows.length < pageSize;
    } catch (err: any) {
      loadError = err?.message || 'Failed to load OData rows';
      isLoadedAll = true;
    } finally {
      isLoading = false;
    }
  }

  async function resetAndLoad() {
    if (!server) return;
    rows = [];
    isLoadedAll = false;
    loadError = null;
    await loadNextPage();
  }

  function getEntityType(metadata: any, setName: string) {
    const entitySets = metadata?.entitySets || {};
    const entityTypes = metadata?.entityTypes || {};
    const set = entitySets[setName];
    if (!set?.entityType) return null;

    if (entityTypes[set.entityType]) return entityTypes[set.entityType];
    const lower = String(set.entityType).toLowerCase();
    return (
      entityTypes[lower] ||
      Object.values(entityTypes).find((item: any) =>
        String(item.fullTypeName).toLowerCase() === lower ||
        String(item.typeName).toLowerCase() === lower.split('.').pop()
      ) ||
      null
    );
  }

  function mapEdmDataType(edmType: string) {
    if (/Int64/i.test(edmType)) return 'bigint';
    if (/Int32|Int16|Byte/i.test(edmType)) return 'int';
    if (/Decimal|Double|Single/i.test(edmType)) return 'decimal';
    if (/Boolean/i.test(edmType)) return 'boolean';
    if (/Date|Time/i.test(edmType)) return 'datetime';
    return 'string';
  }

  function buildTableStructure(setName: string, entityType: any, dataRows: any[] = []) {
    const properties = [...(entityType?.properties || [])];
    if (properties.length === 0) {
      const names = new Set<string>();
      for (const row of dataRows || []) {
        if (!row || typeof row !== 'object') continue;
        for (const name of Object.keys(row)) {
          if (!name.startsWith('@odata')) names.add(name);
        }
      }
      for (const name of names) {
        const sample = (dataRows || []).find(row => row && Object.prototype.hasOwnProperty.call(row, name))?.[name];
        let dataType = 'string';
        if (typeof sample === 'number') dataType = Number.isInteger(sample) ? 'int' : 'decimal';
        else if (typeof sample === 'boolean') dataType = 'boolean';
        else if (typeof sample === 'string' && /\d{4}-\d{2}-\d{2}T/.test(sample)) dataType = 'datetime';
        properties.push({ name, type: dataType, nullable: true });
      }
    }
    const keyNames = new Set(entityType?.keyProperties || []);
    return {
      __isDynamicStructure: properties.length === 0,
      objectTypeField: 'tables',
      pureName: setName,
      schemaName: '',
      tableRowCount: null,
      primaryKey:
        keyNames.size > 0
          ? {
              columns: Array.from(keyNames).map(columnName => ({ columnName })),
            }
          : null,
      foreignKeys: [],
      columns: properties.map(property => ({
        columnName: property.name,
        dataType: mapEdmDataType(property.type),
        displayedDataType: property.type,
        notNull: property.nullable === false,
        isPrimaryKey: keyNames.has(property.name),
      })),
    };
  }

</script>

<div class="rest-api-data-tab" data-testid="RestApiDataTab_container">
  {#if server}
    {#key rows.length}
      <DataGrid
        {tabid}
        config={$config}
        setConfig={config.update}
        cache={$cache}
        setCache={cache.update}
        {display}
        gridCoreComponent={ArrayDataGridCore}
        conid={conid}
        server={server}
        endpoint={endpoint}
        externalDisplay={display}
        isDynamicStructure={structure.__isDynamicStructure}
        hasMultiColumnFilter
        rows={rows}
        errorMessage={loadError}
        isLoading={isLoading}
        isLoadedAll={isLoadedAll}
        onLoadNextData={loadNextPage}
      />
    {/key}
  {:else}
    <LoadingInfo wrapper message={`Loading ${entitySet}...`} />
  {/if}
</div>

<style>
  .rest-api-data-tab {
    height: 100%;
  }
</style>
