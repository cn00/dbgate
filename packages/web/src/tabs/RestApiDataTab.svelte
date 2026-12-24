<script lang="ts" context="module">
  export const matchingProps = ['conid', 'entitySet', 'endpoint'];
</script>

<script lang="ts">
  import { writable } from 'svelte/store';
  import { createGridCache, createGridConfig, FreeTableGridDisplay } from 'dbgate-datalib';
  import { useConnectionInfo, useRestApiInfo } from '../utility/metadataLoaders';
  import { apiCall } from '../utility/api';
  import { getIntSettingsValue } from '../settings/settingsTools';
  import { parseFilter } from 'dbgate-filterparser';
  import { evalFilterBehaviour } from 'dbgate-tools';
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
  let lastFilterKey = '';
  let loadGeneration = 0;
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

  $: filterKey = JSON.stringify({
    filters: $config?.filters || {},
    multiColumnFilter: $config?.multiColumnFilter || null,
    disabledFilterColumns: $config?.disabledFilterColumns || [],
    disabledMultiColumnFilter: $config?.disabledMultiColumnFilter || false,
    sort: $config?.sort || [],
  });
  $: if (loadedKey && filterKey !== lastFilterKey) {
    lastFilterKey = filterKey;
    if (rows.length > 0 || isLoading) void resetAndLoad();
  }

  function formatODataValue(value: any) {
    if (value === null || value === undefined) return 'null';
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'number') return String(value);
    return `'${String(value).replace(/'/g, "''")}'`;
  }

  function replacePlaceholder(condition: any, columnName: string): any {
    if (!condition || typeof condition !== 'object') return condition;
    if (Array.isArray(condition)) return condition.map(item => replacePlaceholder(item, columnName));
    if (condition.exprType === 'placeholder') return { exprType: 'column', columnName };
    return Object.fromEntries(
      Object.entries(condition).map(([key, value]) => [key, replacePlaceholder(value, columnName)])
    );
  }

  function convertODataCondition(condition: any, availableColumns: string[] = []): string | null {
    if (!condition) return null;

    if (condition.conditionType === 'and' || condition.conditionType === 'or') {
      const parts = (condition.conditions || [])
        .map(item => convertODataCondition(item, availableColumns))
        .filter(Boolean);
      if (parts.length === 0) return null;
      if (parts.length === 1) return parts[0];
      return `(${parts.join(condition.conditionType === 'and' ? ' and ' : ' or ')})`;
    }

    if (condition.conditionType === 'not') {
      const inner = convertODataCondition(condition.condition, availableColumns);
      return inner ? `not (${inner})` : null;
    }

    if (condition.conditionType === 'binary') {
      const columnName = condition.left?.exprType === 'column' ? condition.left.columnName : null;
      if (!columnName) return null;
      const operators: Record<string, string> = {
        '=': 'eq',
        '!=': 'ne',
        '<>': 'ne',
        '<': 'lt',
        '<=': 'le',
        '>': 'gt',
        '>=': 'ge',
      };
      const operator = operators[condition.operator];
      return operator ? `${columnName} ${operator} ${formatODataValue(condition.right?.value)}` : null;
    }

    if (condition.conditionType === 'like') {
      const columnName = condition.left?.exprType === 'column' ? condition.left.columnName : null;
      if (!columnName) return null;
      const pattern = String(condition.right?.value ?? '');
      const startsWithPercent = pattern.startsWith('%');
      const endsWithPercent = pattern.endsWith('%');
      const text = pattern.replace(/^%/, '').replace(/%$/, '');
      if (startsWithPercent && endsWithPercent) return `contains(${columnName},${formatODataValue(text)})`;
      if (endsWithPercent) return `startswith(${columnName},${formatODataValue(text)})`;
      if (startsWithPercent) return `endswith(${columnName},${formatODataValue(text)})`;
      return `${columnName} eq ${formatODataValue(text)}`;
    }

    return null;
  }

  function buildODataFilter(): string | null {
    const availableColumns = (structure?.columns || []).map(column => column.columnName).filter(Boolean);
    const conditions: string[] = [];

    for (const [columnName, rawFilter] of Object.entries($config?.filters || {})) {
      if (!rawFilter || ($config?.disabledFilterColumns || []).includes(columnName)) continue;
      try {
        const parsed = parseFilter(String(rawFilter), evalFilterBehaviour);
        const expression = convertODataCondition(
          replacePlaceholder(parsed, columnName),
          availableColumns
        );
        if (expression) conditions.push(expression);
      } catch {
        // Ignore invalid filter expressions.
      }
    }

    if ($config?.multiColumnFilter && !$config?.disabledMultiColumnFilter) {
      try {
        const parsed = parseFilter(String($config.multiColumnFilter), evalFilterBehaviour);
        const expressions = availableColumns
          .map(columnName =>
            convertODataCondition(replacePlaceholder(parsed, columnName), availableColumns)
          )
          .filter(Boolean);
        if (expressions.length > 0) conditions.push(`(${expressions.join(' or ')})`);
      } catch {
        // Ignore invalid multi-column filters.
      }
    }

    return conditions.length > 0 ? conditions.join(' and ') : null;
  }

  function buildODataOrderBy(): string | null {
    const sort = $config?.sort || [];
    if (sort.length === 0) return null;
    return sort
      .map(item => `${item.uniqueName} ${String(item.order || 'ASC').toLowerCase()}`)
      .join(',');
  }

  function getResponseData(response: any) {
    if (response?.data !== undefined) return response.data;
    return response;
  }

  async function loadNextPage() {
    if (!server || isLoading || isLoadedAll) return;
    const generation = loadGeneration;
    isLoading = true;
    loadError = null;
    const pageSize = getIntSettingsValue('dataGrid.pageSize', 100, 5, 50000);
    const odataFilter = buildODataFilter();
    const odataOrderBy = buildODataOrderBy();
    const parameters: Record<string, any> = {
      '$top': pageSize,
      '$skip': rows.length,
    };
    if (odataFilter) parameters['$filter'] = odataFilter;
    if (odataOrderBy) parameters['$orderby'] = odataOrderBy;

    try {
      const response = await apiCall('rest-connections/execute', {
        conid,
        server,
        endpoint,
        method: 'GET',
        parameters,
      });
      if (generation !== loadGeneration) return;
      if (response?.errorMessage) throw new Error(response.errorMessage);

      const data = getResponseData(response);
      const nextRows = Array.isArray(data) ? data : (Array.isArray(data?.value) ? data.value : []);
      rows = [...rows, ...nextRows];
      isLoadedAll = nextRows.length < pageSize;
    } catch (err: any) {
      if (generation !== loadGeneration) return;
      loadError = err?.message || 'Failed to load OData rows';
      isLoadedAll = true;
    } finally {
      if (generation === loadGeneration) isLoading = false;
    }
  }

  async function resetAndLoad() {
    if (!server) return;
    loadGeneration += 1;
    const generation = loadGeneration;
    isLoadedAll = false;
    loadError = null;
    isLoading = false;

    const pageSize = getIntSettingsValue('dataGrid.pageSize', 100, 5, 50000);
    const odataFilter = buildODataFilter();
    const odataOrderBy = buildODataOrderBy();
    const parameters: Record<string, any> = {
      '$top': pageSize,
      '$skip': 0,
    };
    if (odataFilter) parameters['$filter'] = odataFilter;
    if (odataOrderBy) parameters['$orderby'] = odataOrderBy;

    isLoading = true;
    try {
      const response = await apiCall('rest-connections/execute', {
        conid,
        server,
        endpoint,
        method: 'GET',
        parameters,
      });
      if (generation !== loadGeneration) return;
      if (response?.errorMessage) throw new Error(response.errorMessage);
      const data = getResponseData(response);
      const nextRows = Array.isArray(data) ? data : (Array.isArray(data?.value) ? data.value : []);
      rows = nextRows;
      isLoadedAll = nextRows.length < pageSize;
    } catch (err: any) {
      if (generation !== loadGeneration) return;
      loadError = err?.message || 'Failed to load OData rows';
      isLoadedAll = true;
    } finally {
      if (generation === loadGeneration) isLoading = false;
    }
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
  {:else}
    <LoadingInfo wrapper message={`Loading ${entitySet}...`} />
  {/if}
</div>

<style>
  .rest-api-data-tab {
    height: 100%;
  }
</style>
