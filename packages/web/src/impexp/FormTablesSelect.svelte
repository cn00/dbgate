<script lang="ts">
  import _ from 'lodash';
  import { derived } from 'svelte/store';
  import { getEntitySetEndpoints } from '../utility/odataMetadata';

  import FormStyledButton from '../buttons/FormStyledButton.svelte';

  import { getFormContext } from '../forms/FormProviderCore.svelte';
  import FormSelectField from '../forms/FormSelectField.svelte';
  import { useConnectionInfo, useDatabaseInfo, useRestApiInfo } from '../utility/metadataLoaders';
  import { _t } from '../translations';

  export let conidName;
  export let databaseName;
  export let schemaName;
  export let isOData = false;
  export let name;

  const { values, setFieldValue } = getFormContext();

  $: coninfo = useConnectionInfo({ conid: $values[conidName] });
  $: dbinfo = isOData
    ? derived(useRestApiInfo({ conid: $values[conidName] }), info => ({
        tables: getEntitySetEndpoints(info).map(endpoint => ({ pureName: endpoint.name })),
      }))
    : useDatabaseInfo({
        conid: $values[conidName],
        database: $coninfo?.useSeparateSchemas
          ? `${$values[databaseName]}::${$values[schemaName]}`
          : $values[databaseName],
      });

  const objectName = x => {
    if (isOData) return x.pureName;
    const schema = x.schemaName || $values[schemaName];
    return schema ? `${schema}.${x.pureName}` : x.pureName;
  };

  $: tablesOptions = _.compact([
    ...($dbinfo?.tables || []),
    ...($dbinfo?.views || []),
    ...($dbinfo?.matviews || []),
    ...($dbinfo?.collections || []),
  ])
    .filter(x => isOData || !$values[schemaName] || x.schemaName == $values[schemaName])
    .map(x => ({
      value: objectName(x),
      label: objectName(x),
      pureName: x.pureName,
    }));
  $: tableSelectionOptions = [
    ...($values[name] || [])
      .filter(value => !tablesOptions.some(option => option.value == value))
      .map(value => ({ value, label: value })),
    ...tablesOptions,
  ];

  $: if (!isOData && $values[schemaName] && ($values[name] || []).some(value => !value.includes('.'))) {
    const renamed = {};
    const normalized = ($values[name] || []).map(value => {
      if (value.includes('.')) return value;
      const match = tablesOptions.find(option => option.pureName == value);
      if (!match) return value;
      for (const prefix of ['targetName', 'columns', 'actionType', 'sourceFile']) {
        const oldKey = `${prefix}_${value}`;
        const newKey = `${prefix}_${match.value}`;
        if ($values[oldKey] !== undefined) renamed[newKey] = $values[oldKey];
      }
      return match.value;
    });
    if (normalized.some((value, index) => value != $values[name][index]) || Object.keys(renamed).length) {
      values.update(current => ({ ...current, ...renamed, [name]: normalized }));
    }
  }
</script>

<div class="wrapper">
  <FormSelectField {...$$restProps} {name} options={tableSelectionOptions} isMulti templateProps={{ noMargin: true }} />

  <div>
    {#each ['tables', 'views', 'matviews', 'collections'] as field}
      {#if $dbinfo && $dbinfo[field]?.length > 0}
        <FormStyledButton
          type="button"
          value={_t('common.allFields', { defaultMessage: 'All {field}', values: { field } })}
          data-testid={`FormTablesSelect_buttonAll_${field}`}
          on:click={() =>
            setFieldValue(
              name,
              _.compact(_.uniq([...($values[name] || []), ...($dbinfo[field]?.map(objectName) || [])]))
            )}
        />
      {/if}
    {/each}

    <FormStyledButton type="button" data-testid="FormTablesSelect_removeAll" value={_t('common.removeAll', { defaultMessage: "Remove all" })} on:click={() => setFieldValue(name, [])} />
  </div>
</div>

<style>
  .wrapper {
    margin: var(--dim-large-form-margin);
  }
</style>
