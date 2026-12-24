<script lang="ts" context="module">
  export const matchingProps = ['conid', 'endpoint', 'method'];
</script>

<script lang="ts">
  import { apiCall } from '../utility/api';
  import { useConnectionInfo, useRestApiInfo } from '../utility/metadataLoaders';
  import LoadingInfo from '../elements/LoadingInfo.svelte';
  import ErrorInfo from '../elements/ErrorInfo.svelte';
  import FormStyledButton from '../buttons/FormStyledButton.svelte';

  export let conid;
  export let endpoint = '';
  export let method = 'GET';

  let selectedMethod = String(method || 'GET').toUpperCase();
  let parameterValues: Record<string, any> = {};
  let lookupOptions: Record<string, Array<{ label: string; value: any }>> = {};
  let loadingLookup: Record<string, boolean> = {};
  let executing = false;
  let response: any = null;
  let executionError = '';
  let loadKey = '';

  $: connection = useConnectionInfo({ conid });
  $: apiInfo = useRestApiInfo({ conid });
  $: definition = $apiInfo?.errorMessage
    ? null
    : ($apiInfo?.categories
      ? $apiInfo
      : ($apiInfo?.definition?.categories
        ? $apiInfo.definition
        : ($apiInfo?.restApiDefinition || null)));
  $: loadingDefinition = $apiInfo === undefined;
  $: definitionError = $apiInfo?.errorMessage || '';
  $: server =
    $connection?.apiServerUrl2 ||
    $connection?.apiServerUrl1 ||
    definition?.servers?.[0]?.url ||
    '';
  $: isOData =
    String($connection?.engine || '').includes('odata') ||
    definition?.categories?.some(category =>
      category.endpoints?.some(item => String(item.path).includes('$'))
    );

  $: availableEndpoints =
    definition?.categories?.flatMap(category => category.endpoints || []).filter(item => item.path === endpoint) || [];
  $: if (
    availableEndpoints.length > 0 &&
    !availableEndpoints.some(item => String(item.method).toUpperCase() === selectedMethod)
  ) {
    selectedMethod = String(availableEndpoints[0].method).toUpperCase();
  }
  $: selectedEndpoint =
    availableEndpoints.find(item => String(item.method).toUpperCase() === selectedMethod) || null;
  $: nextLoadKey = `${conid}:${endpoint}:${selectedMethod}:${JSON.stringify(definition)}`;
  $: if (definition && nextLoadKey !== loadKey) {
    loadKey = nextLoadKey;
    parameterValues = {};
    lookupOptions = {};
    response = null;
    executionError = '';
    void loadLookupOptions(selectedEndpoint);
  }

  const oDataQueryOptions = [
    { name: '$filter', label: 'Filter', placeholder: "name eq 'Alice'" },
    { name: '$select', label: 'Select', placeholder: 'id,name' },
    { name: '$expand', label: 'Expand', placeholder: 'Orders' },
    { name: '$orderby', label: 'Order by', placeholder: 'name asc' },
    { name: '$top', label: 'Top', placeholder: '10' },
    { name: '$skip', label: 'Skip', placeholder: '0' },
    { name: '$count', label: 'Include count', type: 'boolean' },
    { name: '$search', label: 'Search', placeholder: 'text' },
  ];

  function setParameterValue(name: string, value: any) {
    parameterValues = { ...parameterValues, [name]: value };
  }

  function getResponseData(result: any) {
    if (result == null) return null;
    if (Object.prototype.hasOwnProperty.call(result, 'data')) return result.data;
    return result;
  }

  function getLookupRows(result: any): any[] {
    const data = getResponseData(result);
    if (Array.isArray(data)) return data;
    if (Array.isArray(data?.value)) return data.value;
    if (Array.isArray(data?.items)) return data.items;
    return [];
  }

  async function loadLookupOptions(endpointDefinition: any) {
    if (!endpointDefinition || !server) return;

    for (const parameter of endpointDefinition.parameters || []) {
      if (!parameter.odataLookupPath) continue;

      loadingLookup = { ...loadingLookup, [parameter.name]: true };
      try {
        const result = await apiCall('rest-connections/execute', {
          conid,
          server,
          endpoint: parameter.odataLookupPath,
          method: 'GET',
          parameters: {},
        });

        if (result?.errorMessage) throw new Error(result.errorMessage);

        const rows = getLookupRows(result);
        const first = rows.find(row => row && typeof row === 'object');
        const valueField =
          parameter.odataLookupValueField ||
          (first && Object.prototype.hasOwnProperty.call(first, 'id') ? 'id' : first ? Object.keys(first)[0] : 'id');
        const labelField =
          parameter.odataLookupLabelField ||
          (first ? Object.keys(first).find(key => /name/i.test(key)) : null) ||
          (first ? Object.keys(first).find(key => key !== valueField) : null) ||
          valueField;

        lookupOptions = {
          ...lookupOptions,
          [parameter.name]: rows
            .map(row => {
              if (row == null) return null;
              if (typeof row !== 'object') return { label: String(row), value: row };
              if (row[valueField] === undefined) return null;
              return {
                label: row[labelField] === undefined ? String(row[valueField]) : String(row[labelField]),
                value: row[valueField],
              };
            })
            .filter(Boolean),
        };
      } catch (err: any) {
        lookupOptions = { ...lookupOptions, [parameter.name]: [] };
        executionError = err?.message || 'Failed to load lookup values';
      } finally {
        loadingLookup = { ...loadingLookup, [parameter.name]: false };
      }
    }
  }

  async function executeEndpoint() {
    if (!selectedEndpoint || !server) return;

    const missingRequired = (selectedEndpoint.parameters || []).filter(parameter =>
      parameter.required &&
      (parameterValues[parameter.name] === undefined ||
        parameterValues[parameter.name] === null ||
        String(parameterValues[parameter.name]).trim() === '')
    );
    if (missingRequired.length > 0) {
      executionError = `Required parameter${missingRequired.length === 1 ? '' : 's'}: ${missingRequired
        .map(parameter => parameter.name)
        .join(', ')}`;
      return;
    }

    executing = true;
    executionError = '';
    response = null;
    try {
      const result = await apiCall('rest-connections/execute', {
        conid,
        server,
        endpoint,
        method: selectedMethod,
        parameters: parameterValues,
      });
      if (result?.errorMessage) throw new Error(result.errorMessage);
      response = result;
    } catch (err: any) {
      executionError = err?.message || 'Request failed';
    } finally {
      executing = false;
    }
  }

  function formatResponse(value: any) {
    if (value == null) return '';
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value?.data ?? value, null, 2);
    } catch {
      return String(value);
    }
  }
</script>

<div class="rest-api-tab" data-testid="RestApiTab_container">
  {#if loadingDefinition}
    <LoadingInfo message="Loading REST API definition..." wrapper />
  {:else if definitionError}
    <ErrorInfo message={definitionError} isSmall />
  {:else if !definition}
    <ErrorInfo message="REST API definition is not available" isSmall />
  {:else}
    <div class="request-bar">
      <select
        class="method-select method-{selectedMethod.toLowerCase()}"
        value={selectedMethod}
        data-testid="RestApiTab_method"
        on:change={event => (selectedMethod = event.currentTarget.value)}
      >
        {#each Array.from(new Set(availableEndpoints.map(item => String(item.method).toUpperCase()))) as availableMethod}
          <option value={availableMethod}>{availableMethod}</option>
        {/each}
      </select>
      <input
        class="url-input"
        value={server ? new URL(endpoint.replace(/^\//, ''), server.endsWith('/') ? server : `${server}/`).toString() : endpoint}
        readonly
        data-testid="RestApiTab_url"
      />
      <FormStyledButton
        value={executing ? 'Sending...' : 'Send'}
        disabled={executing || !selectedEndpoint}
        data-testid="RestApiTab_send"
        on:click={executeEndpoint}
      />
    </div>

    {#if selectedEndpoint}
      {#if selectedEndpoint.description}
        <div class="description">{selectedEndpoint.description}</div>
      {/if}

      <div class="parameters" data-testid="RestApiTab_parameters">
        {#each selectedEndpoint.parameters || [] as parameter (parameter.name)}
          <label class="parameter" data-testid={`RestApiTab_parameter_${parameter.name}`}>
            <span class="parameter-name">
              {parameter.name}
              {#if parameter.required}<span class="required">*</span>{/if}
            </span>
            {#if parameter.odataLookupPath}
              {#if loadingLookup[parameter.name]}
                <span class="lookup-loading">Loading values...</span>
              {:else}
                <select
                  value={parameterValues[parameter.name] ?? ''}
                  on:change={event => setParameterValue(parameter.name, event.currentTarget.value)}
                >
                  <option value="">(not selected)</option>
                  {#each lookupOptions[parameter.name] || [] as option (String(option.value))}
                    <option value={option.value}>{option.label}</option>
                  {/each}
                </select>
              {/if}
            {:else if parameter.in === 'body'}
              <textarea
                value={parameterValues[parameter.name] ?? parameter.defaultValue ?? ''}
                placeholder={parameter.description || '{}'}
                on:input={event => setParameterValue(parameter.name, event.currentTarget.value)}
              ></textarea>
            {:else if parameter.options?.length}
              <select
                value={parameterValues[parameter.name] ?? parameter.defaultValue ?? ''}
                on:change={event => setParameterValue(parameter.name, event.currentTarget.value)}
              >
                <option value="">(not selected)</option>
                {#each parameter.options as option}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
            {:else}
              <input
                type="text"
                value={parameterValues[parameter.name] ?? parameter.defaultValue ?? ''}
                placeholder={parameter.description || parameter.dataType || ''}
                on:input={event => setParameterValue(parameter.name, event.currentTarget.value)}
              />
            {/if}
            {#if parameter.description && !parameter.odataLookupPath}
              <span class="parameter-description">{parameter.description}</span>
            {/if}
          </label>
        {/each}

        {#if isOData && selectedMethod === 'GET' && endpoint !== '/$metadata'}
          {#each oDataQueryOptions as option}
            <label class="parameter" data-testid={`RestApiTab_parameter_${option.name}`}>
              <span class="parameter-name">{option.label}</span>
              {#if option.type === 'boolean'}
                <label class="checkbox">
                  <input
                    type="checkbox"
                    checked={parameterValues[option.name] === true}
                    on:change={event => setParameterValue(option.name, event.currentTarget.checked)}
                  />
                  <span>Enabled</span>
                </label>
              {:else}
                <input
                  type={option.name === '$top' || option.name === '$skip' ? 'number' : 'text'}
                  min={option.name === '$top' || option.name === '$skip' ? '0' : undefined}
                  value={parameterValues[option.name] ?? ''}
                  placeholder={option.placeholder}
                  on:input={event => setParameterValue(option.name, event.currentTarget.value)}
                />
              {/if}
            </label>
          {/each}
        {/if}
      </div>

      {#if executionError}
        <ErrorInfo message={executionError} isSmall />
      {/if}

      {#if executing}
        <LoadingInfo message="Sending request..." isSmall />
      {/if}

      {#if response !== null}
        <div class="response" data-testid="RestApiTab_response">
          <div class="response-title">Response</div>
          <pre>{formatResponse(response)}</pre>
        </div>
      {/if}
    {/if}
  {/if}
</div>

<style>
  .rest-api-tab {
    height: 100%;
    overflow: auto;
    padding: 14px;
  }

  .request-bar {
    display: grid;
    grid-template-columns: 110px minmax(180px, 1fr) auto;
    gap: 8px;
    align-items: center;
  }

  .method-select,
  .url-input,
  .parameter input,
  .parameter select,
  .parameter textarea {
    box-sizing: border-box;
    width: 100%;
    border: var(--theme-input-border);
    border-radius: var(--dim-radius-md);
    background: var(--theme-input-background);
    color: var(--theme-input-foreground);
    padding: 9px 10px;
    font-family: inherit;
  }

  .method-select {
    font-weight: 700;
  }

  .method-get { color: #2a7; }
  .method-post { color: #b77800; }
  .method-put,
  .method-patch { color: #4a74a5; }
  .method-delete { color: #c44; }

  .description {
    margin: 10px 0;
    opacity: 0.75;
  }

  .parameters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 10px;
    margin-top: 12px;
  }

  .parameter {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .parameter-name {
    font-size: 12px;
    font-weight: 600;
  }

  .required { color: #c44; }

  .parameter-description,
  .lookup-loading {
    font-size: 11px;
    opacity: 0.7;
  }

  .parameter textarea {
    min-height: 100px;
    resize: vertical;
  }

  .checkbox {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .response {
    margin-top: 14px;
  }

  .response-title {
    font-weight: 600;
    margin-bottom: 5px;
  }

  pre {
    max-height: 420px;
    overflow: auto;
    margin: 0;
    padding: 10px;
    border: var(--theme-card-border);
    background: var(--theme-card-background);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
</style>
