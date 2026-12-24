<script lang="ts">
  import { onMount } from 'svelte';
  import ArrayDataGridCore from './ArrayDataGridCore.svelte';
  import { apiCall } from '../utility/api';
  import { getIntSettingsValue } from '../settings/settingsTools';
  import { parseFilter } from 'dbgate-filterparser';
  import { evalFilterBehaviour } from 'dbgate-tools';
  import { writable } from 'svelte/store';
  import { createGridCache, createGridConfig, FreeTableGridDisplay } from 'dbgate-datalib';

  export let conid;
  export let server;
  export let endpoint;
  export let display;

  let loadedRows: any[] = [];
  let isLoading = false;
  let isLoadedAll = false;
  let loadError: string | null = null;
  let lastCacheRefreshTime = -1;
  let mountedKey = '';

  const restConfig = writable(createGridConfig());
  const restCache = writable(createGridCache());

  $: restModel = {
    structure: {
      __isDynamicStructure: false,
      pureName: 'odata',
      schemaName: '',
      foreignKeys: [],
      columns: inferColumns(loadedRows),
    },
    rows: loadedRows,
  };
  $: restDisplay = new FreeTableGridDisplay(
    restModel,
    $restConfig,
    restConfig.update,
    $restCache,
    restCache.update,
    { filterable: true }
  );


  $: cacheRefreshTime = display?.cache?.refreshTime ?? 0;
  $: if (cacheRefreshTime !== lastCacheRefreshTime) {
    lastCacheRefreshTime = cacheRefreshTime;
    if (mountedKey) resetAndLoad();
  }

  onMount(() => {
    mountedKey = `${conid}:${server}:${endpoint}`;
    void resetAndLoad();
  });

  function getResponseData(response: any) {
    if (response?.data !== undefined) return response.data;
    return response;
  }

  function inferColumns(rows: any[]) {
    const names = new Set<string>();
    for (const row of rows || []) {
      if (!row || typeof row !== 'object') continue;
      for (const name of Object.keys(row)) {
        if (!name.startsWith('@odata')) names.add(name);
      }
    }
    return Array.from(names).map(columnName => {
      const sample = (rows || []).find(row => row && Object.prototype.hasOwnProperty.call(row, columnName))?.[columnName];
      let dataType = 'string';
      if (typeof sample === 'number') dataType = Number.isInteger(sample) ? 'int' : 'decimal';
      else if (typeof sample === 'boolean') dataType = 'boolean';
      else if (typeof sample === 'string' && /\d{4}-\d{2}-\d{2}T/.test(sample)) dataType = 'datetime';
      return {
        columnName,
        dataType,
        displayedDataType: dataType,
        notNull: false,
      };
    });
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
      return parts.length === 1
        ? parts[0]
        : `(${parts.join(condition.conditionType === 'and' ? ' and ' : ' or ')})`;
    }
    if (condition.conditionType === 'not') {
      const inner = convertODataCondition(condition.condition, availableColumns);
      return inner ? `not (${inner})` : null;
    }
    if (condition.conditionType === 'anyColumnPass') {
      const parts = availableColumns
        .map(columnName =>
          convertODataCondition(replacePlaceholder(condition.placeholderCondition, columnName), availableColumns)
        )
        .filter(Boolean);
      return parts.length > 0 ? `(${parts.join(' or ')})` : null;
    }
    if (condition.conditionType === 'binary') {
      const columnName = condition.left?.exprType === 'column' ? condition.left.columnName : null;
      if (!columnName) return null;
      const operatorMap: Record<string, string> = {
        '=': 'eq',
        '!=': 'ne',
        '<>': 'ne',
        '<': 'lt',
        '<=': 'le',
        '>': 'gt',
        '>=': 'ge',
      };
      const operator = operatorMap[condition.operator];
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
    const availableColumns = (display?.columns || []).map(column => column.columnName).filter(Boolean);
    const conditions: string[] = [];
    for (const [columnName, rawFilter] of Object.entries(display?.config?.filters || {})) {
      if (!rawFilter || display?.isFilterDisabled?.(columnName)) continue;
      try {
        const expression = convertODataCondition(
          replacePlaceholder(parseFilter(String(rawFilter), evalFilterBehaviour), columnName),
          availableColumns
        );
        if (expression) conditions.push(expression);
      } catch {
        // Ignore invalid filter expressions.
      }
    }
    if (display?.config?.multiColumnFilter && !display.isMultiColumnFilterDisabled?.()) {
      try {
        const expression = convertODataCondition(
          { conditionType: 'anyColumnPass', placeholderCondition: parseFilter(
            String(display.config.multiColumnFilter),
            evalFilterBehaviour
          ) },
          availableColumns
        );
        if (expression) conditions.push(expression);
      } catch {
        // Ignore invalid multi-column filter expressions.
      }
    }
    return conditions.length > 0 ? conditions.join(' and ') : null;
  }

  function buildRequestParameters(offset: number, pageSize: number) {
    const parameters: Record<string, any> = {
      '$top': pageSize,
      '$skip': offset,
    };
    const odataFilter = buildODataFilter();
    if (odataFilter) parameters['$filter'] = odataFilter;

    const sort = display?.config?.sort || [];
    if (sort.length > 0) {
      parameters['$orderby'] = sort
        .map(item => `${item.uniqueName} ${String(item.order || 'ASC').toLowerCase()}`)
        .join(',');
    }

    const selectedColumns = (display?.columns || [])
      .filter(column => display.isColumnChecked?.(column) !== false)
      .map(column => column.columnName)
      .filter(Boolean);
    if (selectedColumns.length > 0) parameters['$select'] = selectedColumns.join(',');
    return parameters;
  }

  async function loadNextPage() {
    if (isLoading || isLoadedAll || !conid || !server || !endpoint) return;
    isLoading = true;
    loadError = null;
    const pageSize = getIntSettingsValue('dataGrid.pageSize', 100, 5, 50000);

    try {
      const response = await apiCall('rest-connections/execute', {
        conid,
        server,
        endpoint,
        method: 'GET',
        parameters: buildRequestParameters(loadedRows.length, pageSize),
      });
      if (response?.errorMessage) throw new Error(response.errorMessage);

      const data = getResponseData(response);
      const nextRows = Array.isArray(data) ? data : (Array.isArray(data?.value) ? data.value : []);
      loadedRows = [...loadedRows, ...nextRows];
      isLoadedAll = nextRows.length < pageSize;
    } catch (err: any) {
      loadError = err?.message || 'Failed to load OData rows';
      isLoadedAll = true;
    } finally {
      isLoading = false;
    }
  }

  async function resetAndLoad() {
    loadedRows = [];
    isLoadedAll = false;
    loadError = null;
    await loadNextPage();
  }
</script>

<ArrayDataGridCore
  {...$$props}
  externalDisplay={restDisplay}
  rows={loadedRows}
  errorMessage={loadError}
  isLoading={isLoading}
  isLoadedAll={isLoadedAll}
  onLoadNextData={loadNextPage}
/>
