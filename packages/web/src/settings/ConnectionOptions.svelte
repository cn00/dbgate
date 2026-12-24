<script lang="ts">
  import { onMount } from 'svelte';
  import { getFormContext } from '../forms/FormProviderCore.svelte';
  import SelectField from '../forms/SelectField.svelte';
  import TextField from '../forms/TextField.svelte';
  import InlineButton from '../buttons/InlineButton.svelte';
  import FontIcon from '../icons/FontIcon.svelte';
  import { apiCall } from '../utility/api';
  import { _t } from '../translations';

  export let engine: string;
  export let disabled = false;

  const { values, setFieldValue } = getFormContext();
  let descriptions: Record<string, string> = {};
  let secretOptions: string[] = [];
  let loading = true;
  let loadError = false;
  let hiddenOptions: Record<string, boolean> = {};

  $: options = {
    ...($values.isReadOnly && !$values.duckdbOptions?.access_mode ? { access_mode: 'READ_ONLY' } : {}),
    ...($values.duckdbOptions || {}),
  };
  $: availableOptions = Object.keys(descriptions)
    .filter(name => !(name in options))
    .sort()
    .map(name => ({ label: name, value: name }));

  onMount(async () => {
    try {
      const result = await apiCall('plugins/connection-options', { engine });
      if (!result || result.errorMessage) {
        loadError = true;
      } else {
        descriptions = result.descriptions;
        secretOptions = result.secretOptions;
      }
    } catch (error) {
      loadError = true;
      console.error('DBGM-00000 Failed to load connection options', error);
    } finally {
      loading = false;
    }
  });

  function updateOption(name: string, value: string) {
    if (disabled) return;
    setFieldValue('duckdbOptions', { ...options, [name]: value });
    if (name === 'access_mode') setFieldValue('isReadOnly', value === 'READ_ONLY');
  }

  function removeOption(name: string) {
    if (disabled) return;
    const updated = { ...options };
    delete updated[name];
    setFieldValue('duckdbOptions', updated);
    if (name === 'access_mode') setFieldValue('isReadOnly', false);
  }
</script>

<div class="options">
  <div>{_t('connection.duckdbOptions', { defaultMessage: 'DuckDB options' })}</div>
  {#if loading}
    <p>{_t('common.loading', { defaultMessage: 'Loading...' })}</p>
  {:else if loadError}
    <p role="alert">{_t('connection.duckdbOptionsError', { defaultMessage: 'Could not load DuckDB options.' })}</p>
  {:else}
    <SelectField
      options={availableOptions}
      value={null}
      {disabled}
      placeholder={_t('connection.duckdbOptionAdd', { defaultMessage: 'Search and add an option' })}
      data-testid="ConnectionOptions_add"
      on:change={e => updateOption(e.detail, e.detail === 'access_mode' ? 'AUTOMATIC' : '')}
    />
  {/if}
  {#each Object.entries(options) as [name, value] (name)}
    {@const isHidden = hiddenOptions[name] ?? secretOptions.includes(name)}
    <div class="option">
      <label for={'duckdb-option-' + name}>{name}</label>
      {#if descriptions[name]}<div class="description">{descriptions[name]}</div>{/if}
      <div class="input-line">
        {#if name === 'access_mode'}
          <SelectField
            isNative
            value={value}
            options={['AUTOMATIC', 'READ_ONLY', 'READ_WRITE'].map(mode => ({ label: mode, value: mode }))}
            {disabled}
            id={'duckdb-option-' + name}
            data-testid="ConnectionOptions_accessMode"
            on:change={e => updateOption(name, e.detail)}
          />
        {:else}
          <TextField
            id={'duckdb-option-' + name}
            type={isHidden ? 'password' : 'text'}
            value={typeof value === 'string' && value.startsWith('crypt:') ? '' : value}
            placeholder={typeof value === 'string' && value.startsWith('crypt:')
              ? _t('connection.duckdbOptionEncrypted', { defaultMessage: 'Value is encrypted' })
              : ''}
            {disabled}
            data-testid={'ConnectionOptions_value_' + name}
            on:input={e => updateOption(name, e.target['value'])}
          />
          <InlineButton
            {disabled}
            title={_t('connection.duckdbOptionToggleVisibility', { defaultMessage: 'Show or hide value' })}
            data-testid={'ConnectionOptions_toggle_' + name}
            on:click={() => {
              if (!disabled) hiddenOptions = { ...hiddenOptions, [name]: !isHidden };
            }}
          >
            <FontIcon icon={isHidden ? 'icon eye' : 'icon hide'} />
          </InlineButton>
        {/if}
        <InlineButton
          {disabled}
          data-testid={'ConnectionOptions_remove_' + name}
          on:click={() => removeOption(name)}
        >
          <FontIcon icon="icon delete" />
        </InlineButton>
      </div>
    </div>
  {/each}
</div>

<style>
  .options {
    margin: var(--dim-large-form-margin);
  }
  .option {
    margin-top: 12px;
  }
  .description {
    margin: 4px 0;
  }
  .input-line {
    display: flex;
  }
</style>
