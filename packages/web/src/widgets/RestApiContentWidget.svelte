<script lang="ts">
  import { useRestApiInfo } from '../utility/metadataLoaders';
  import openNewTab from '../utility/openNewTab';
  import LoadingInfo from '../elements/LoadingInfo.svelte';
  import ErrorInfo from '../elements/ErrorInfo.svelte';

  export let conid;

  let selectedCategoryName = '';
  let lastLoadKey = '';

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

  function endpointKey(endpoint: any) {
    return `${String(endpoint.method).toUpperCase()} ${endpoint.path}`;
  }

  function selectCategory(categoryName: string) {
    selectedCategoryName = categoryName;
  }

  function openEndpoint(endpoint: any) {
    if (
      String(endpoint.method).toUpperCase() === 'GET' &&
      String(endpoint.path).startsWith('/') &&
      String(endpoint.path).split('/').filter(Boolean).length === 1 &&
      !String(endpoint.path).includes('$')
    ) {
      const entitySet = String(endpoint.path).replace(/^\/+/, '');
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
</script>

<div class="rest-api-widget" data-testid="RestApiContentWidget_container">
  {#if loadingDefinition}
    <LoadingInfo message="Loading REST API definition..." wrapper />
  {:else if definitionError}
    <ErrorInfo message={definitionError} isSmall />
  {:else if !definition}
    <ErrorInfo message="REST API definition is not available" isSmall />
  {:else}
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
            class="endpoint"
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
  {/if}
</div>

<style>
  .rest-api-widget {
    height: 100%;
    overflow: auto;
    padding: 8px;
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
  .endpoint {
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
  .endpoint:hover,
  .categories button.selected {
    background: var(--theme-table-row-selected-background);
  }

  .endpoint {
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

  .method-get { color: #2a7; }
  .method-post { color: #b77800; }
  .method-put,
  .method-patch { color: #4a74a5; }
  .method-delete { color: #c44; }
</style>
