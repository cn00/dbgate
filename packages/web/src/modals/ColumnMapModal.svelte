<script lang="ts">
  import DataFilterControl from '../datagrid/DataFilterControl.svelte';
  import { evalFilterBehaviour } from 'dbgate-tools';
  import { parseFilter } from 'dbgate-filterparser';
  import FormStyledButton from '../buttons/FormStyledButton.svelte';
  import ColumnMapColumnDropdown from '../elements/ColumnMapColumnDropdown.svelte';
  import Link from '../elements/Link.svelte';

  import FormProvider from '../forms/FormProvider.svelte';
  import FormSubmit from '../forms/FormSubmit.svelte';
  import FontIcon from '../icons/FontIcon.svelte';
  import ModalBase from './ModalBase.svelte';
  import { closeCurrentModal } from './modalTools';
  import _ from 'lodash';
  import { _t } from '../translations';

  export let header = _t('columnMapModal.configureColumns', { defaultMessage: 'Configure columns' });
  export let onConfirm;

  export let sourceTableInfo;
  export let targetTableInfo;

  export let initialValue;

  function getResetValue() {
    if (sourceTableInfo && !targetTableInfo) {
      return sourceTableInfo.columns.map(x => ({
        src: x.columnName,
        dst: x.columnName,
        skip: false,
      }));
    }
    if (targetTableInfo && !sourceTableInfo) {
      return targetTableInfo.columns.map(x => ({
        src: x.columnName,
        dst: x.columnName,
        skip: false,
      }));
    }
    if (sourceTableInfo && targetTableInfo) {
      return sourceTableInfo.columns
        .map(x => ({
          src: x.columnName,
          dst: targetTableInfo.columns.find(y => y.columnName == x.columnName)?.columnName,
          skip: false,
        }))
        .filter(x => x.dst != null);
    }
    return [];
  }

  const resetValue = getResetValue();

  function equalValues(v1, v2) {
    if (!v1 || !v2) return false;
    if (v1.length != v2.length) return false;
    for (let i = 0; i < v1.length; i++) {
      if ((v1[i].filter || '') !== (v2[i].filter || '')) return false;
      if (v1[i].src != v2[i].src || v1[i].dst != v2[i].dst || !!v1[i].skip != !!v2[i].skip) return false;
    }
    return true;
  }

  $: differentFromReset = !equalValues(value, resetValue);

  let value = initialValue?.length > 0 ? initialValue : resetValue;

  let sourceSearch = '';
  $: query = sourceSearch.trim().toLowerCase();
  // Keep the original position for every edit.
  $: visibleRows = value
    .map((column, mappingIndex) => ({ mappingIndex, column }))
    .filter(({ column }) => !query || column.src?.toLowerCase().includes(query));
  $: selectedCount = visibleRows.filter(({ column }) => !column.skip).length;
  $: allSelected = visibleRows.length > 0 && selectedCount === visibleRows.length;

  function setVisibleSelection(checked: boolean) {
    const visible = new Set(visibleRows.map(row => row.mappingIndex));
    value = value.map((column, i) => visible.has(i) ? { ...column, skip: !checked, ignore: false } : column);
  }

  function updateRow(index, changes) {
    value = value.map((column, i) => i === index ? { ...column, ...changes, ignore: false } : column);
  }

  let validationError;

  function validate() {
    validationError = null;
    if (!value) return;
    if (value.length == 0) return;
    if (value.every(row => row.skip)) {
      validationError = _t('columnMapModal.selectColumn', { defaultMessage: 'Select at least one column' });
      return;
    }
    if (value.some(x => !x.src || !x.dst)) {
      validationError = _t('columnMapModal.sourceAndTargetColumnsMustBeDefined', { defaultMessage: 'Source and target columns must be defined' });
      return;
    }
    for (const column of value) {
      if (!column.filter?.trim()) continue;
      try {
        parseFilter(column.filter, evalFilterBehaviour);
      } catch {
        validationError = _t('columnMapModal.invalidFilter', {
          defaultMessage: 'Invalid filter for {column}',
          values: { column: column.src },
        });
        return;
      }
    }
    const duplicates = _.chain(value.map(x => x.dst))
      .countBy()
      .pickBy(count => count > 1)
      .keys()
      .value();
    if (duplicates.length > 0) {
      validationError = _t('columnMapModal.targetColumnsMustBeUnique', { defaultMessage: 'Target columns must be unique, duplicates found: ' }) + duplicates.join(', ');
      return;
    }
  }

  $: {
    value;
    validate();
  }
</script>

<FormProvider>
  <ModalBase {...$$restProps}>
    <div slot="header">{header}</div>

    {#if resetValue.length == 0}
      <div class="m-3">
        {_t('columnMapModal.noColumnsDefined', { defaultMessage: 'When no columns are defined in this mapping, source row is copied to target without any modifications' })}
      </div>
    {/if}

    <table>
      <thead>
        <tr>
          <th>
            <label class="select-all">
              <input
                type="checkbox"
                checked={allSelected}
                indeterminate={selectedCount > 0 && !allSelected}
                disabled={!visibleRows.length}
                data-testid="ColumnMapModal_selectAll"
                on:change={e => setVisibleSelection(e.currentTarget.checked)}
              />
              {_t('columnMapModal.use', { defaultMessage: 'Use' })}
            </label>
          </th>
          <th>
            <label>
              {_t('columnMapModal.sourceColumn', { defaultMessage: 'Source column' })}
              <input
                type="search"
                class="source-search"
                data-testid="ColumnMapModal_sourceSearch"
                placeholder={_t('columnMapModal.filterColumns', { defaultMessage: 'Filter columns' })}
                bind:value={sourceSearch}
                on:keydown={e => {
                  if (e.key === 'Enter') e.preventDefault();
                  if (e.key === 'Escape') e.stopPropagation();
                }}
              />
            </label>
          </th>
          <th>{_t('columnMapModal.filter', { defaultMessage: 'Filter' })}</th>
          <th>{_t('columnMapModal.targetColumn', { defaultMessage: 'Target column' })}</th>
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#each visibleRows as { column, mappingIndex }, index (mappingIndex)}
          <tr>
            <td>
              <input
                type="checkbox"
                checked={!column.skip}
                data-testid={`ColumnMapModal_use_${column.src}`}
                on:change={e => updateRow(mappingIndex, { skip: !e.currentTarget.checked })}
              />
            </td>
            <td>
              {#if column.src && !column.manualSource}
                <span class="source-name" data-testid="ColumnMapModal_sourceName">{column.src}</span>
              {:else if sourceTableInfo?.columns?.length}
                <select
                  data-testid="ColumnMapModal_chooseSource"
                  on:change={e => updateRow(mappingIndex, { src: e.currentTarget.value, dst: column.dst || e.currentTarget.value })}
                >
                  <option value="" disabled selected>{_t('columnMapModal.chooseColumn', { defaultMessage: 'Select column' })}</option>
                  {#each sourceTableInfo.columns as column}
                    <option value={column.columnName}>{column.columnName}</option>
                  {/each}
                </select>
              {:else}
                <ColumnMapColumnDropdown
                  value={column.src}
                  onChange={src => updateRow(mappingIndex, { src, manualSource: true })}
                  tableInfo={null}
                />
              {/if}
            </td>
            <td>
              <div class="column-filter">
                <DataFilterControl
                  uniqueName={`columnMap_${index}`}
                  columnName={column.src}
                  filterBehaviour={evalFilterBehaviour}
                  filter={column.filter || ''}
                  setFilter={filter => {
                    updateRow(mappingIndex, { filter });
                  }}
                />
              </div>
            </td>
            <td>
              <ColumnMapColumnDropdown
                value={column.dst}
                onChange={dst => updateRow(mappingIndex, { dst })}
                tableInfo={targetTableInfo}
              />
            </td>
            <td>
              <Link
                onClick={() => {
                  value = value.filter((_, i) => i !== mappingIndex);
                }}>{_t('common.Remove', { defaultMessage: 'Remove' })}</Link
              >
            </td>
          </tr>
        {:else}
          <tr>
            <td colspan="5">
              {query
                ? _t('columnMapModal.noMatchingColumns', { defaultMessage: 'No matching columns' })
                : _t('columnMapModal.noTransformDefined', { defaultMessage: 'No transform defined' })}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>

    {#if validationError}
      <div class="error-result">
        <FontIcon icon="img error" />
        {validationError}
      </div>
    {/if}

    <svelte:fragment slot="footer">
      <FormSubmit
        value="OK"
        disabled={!!validationError}
        on:click={() => {
          closeCurrentModal();
          onConfirm(!value.length || !differentFromReset ? null : value.map(row => _.omit(row, 'manualSource')));
        }}
      />
      <FormStyledButton type="button" value="Close" on:click={closeCurrentModal} />
      <FormStyledButton
        type="button"
        value={_t('columnMapModal.addColumn', { defaultMessage: 'Add column' })}
        on:click={() => {
          sourceSearch = '';
          value = [...value, {}];
        }}
      />
      <FormStyledButton
        type="button"
        value={_t('columnMapModal.reset', { defaultMessage: 'Reset' })}
        disabled={!differentFromReset}
        on:click={() => {
          sourceSearch = '';
          value = resetValue;
        }}
      />
    </svelte:fragment>
  </ModalBase>
</FormProvider>

<style>
  table {
    width: 100%;
    border-collapse: collapse;
  }
  thead {
    position: sticky;
    top: 0;
    z-index: 1;
  }
  th, td {
    border: var(--theme-table-border);
    padding: 5px;
  }
  th {
    background: var(--theme-table-header-background);
  }
  td {
    background: var(--theme-table-cell-background);
  }
  td:first-child {
    text-align: center;
  }
  .select-all {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .source-search {
    display: block;
    box-sizing: border-box;
    width: 100%;
    min-width: 130px;
    margin-top: 4px;
    padding: 5px 8px;
    background: var(--theme-input-background);
    color: var(--theme-input-foreground);
    border: var(--theme-input-border);
    border-radius: var(--dim-radius-md);
    font-weight: normal;
  }
  .source-name {
    overflow-wrap: anywhere;
  }
  .column-filter {
    min-width: 135px;
  }
  .column-filter :global(.wrapper) {
    min-height: 36px;
    margin: 0;
  }
  .column-filter :global(input) {
    padding: 0 8px;
  }
  .error-result {
    margin: 10px;
  }
</style>
