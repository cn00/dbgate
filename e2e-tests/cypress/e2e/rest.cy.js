Cypress.on('uncaught:exception', err => {
  if (err.message.includes("Failed to execute 'importScripts' on 'WorkerGlobalScope'")) {
    return false;
  }
});

beforeEach(() => {
  cy.visit('http://localhost:3000');
  cy.viewport(1250, 900);
});

describe('REST API connections', () => {
  it('GraphQL test', () => {
    cy.contains('REST GraphQL').click();
    cy.contains('products').click();
    cy.testid('GraphQlExplorerNode_toggle_products').click();
    cy.testid('GraphQlExplorerNode_checkbox_products.name').click();
    cy.testid('GraphQlExplorerNode_checkbox_products.price').click();
    cy.testid('GraphQlExplorerNode_checkbox_products.description').click();
    cy.testid('GraphQlExplorerNode_checkbox_products.category').click();
    cy.testid('GraphQlQueryTab_execute').click();
    cy.contains('Electronics');
    cy.themeshot('rest-graphql-query');
  });
  it('REST OpenAPI test', () => {
    cy.contains('REST OpenAPI').click();
    cy.contains('/api/categories').click();
    cy.testid('RestApiEndpointTab_execute').click();
    cy.contains('Electronics');
    cy.themeshot('rest-openapi-query');
  });
  it('REST OData test', () => {
    cy.contains('REST OData').click();
    cy.testid('RestApiContentWidget_entitySet_Users').click();
    cy.testid('RestApiDataTab_container').should('be.visible');
    cy.contains('Henry');
    cy.themeshot('rest-odata-query');
  });

  it('offers export formats for OData entity sets', () => {
    cy.contains('REST OData').click();
    cy.testid('RestApiContentWidget_entitySet_Users').rightclick();
    cy.contains('Export').trigger('mousemove');
    cy.contains('Export advanced...').should('be.visible');
  });

  it('selects multiple OData tables and exports each GET endpoint once', () => {
    cy.intercept('POST', '**/rest-connections/get-api-info', {
      categories: [{
        name: 'EntitySet',
        endpoints: [
          { method: 'GET', path: '/Users', summary: 'Users' },
          { method: 'GET', path: '/sales_orders', summary: 'Orders' },
          { method: 'POST', path: '/Users', summary: 'Users' },
          { method: 'POST', path: '/WriteOnly', summary: 'WriteOnly' },
        ],
      }],
    });
    cy.intercept('POST', '**/runners/start', { body: { errorMessage: 'Stopped before export' } }).as('startMulti');
    cy.contains('REST OData').click();
    cy.testid('RestApiContentWidget_entitySet_Users').rightclick();
    cy.contains('Export').trigger('mousemove');
    cy.contains('Export advanced...').click();
    cy.testid('ImportExportConfigurator_columns_Users').should('be.visible');
    cy.testid('SourceTargetConfig_storageType_target').select('duckdb');
    cy.testid('SourceTargetConfig_exportConcurrency').should('have.value', '5').select('2');
    cy.testid('FormTablesSelect_removeAll').click();
    cy.testid('ImportExportConfigurator_columns_Users').should('not.exist');
    cy.testid('ImportExportTab_executeButton').should('have.class', 'disabled');
    cy.testid('ImportExportTab_generateScriptButton').should('have.class', 'disabled');
    cy.testid('FormTablesSelect_buttonAll_tables').click();
    cy.testid('FormTablesSelect_buttonAll_tables').click();
    cy.testid('ImportExportConfigurator_columns_Orders').should('be.visible');
    cy.testid('ImportExportTab_executeButton').click();
    cy.wait('@startMulti').then(({ request }) => {
      expect(request.body.script.exportConcurrency).to.equal(2);
      const writers = request.body.script.commands.filter(cmd => cmd.functionName === 'duckdbWriter@dbgate-plugin-duckdb');
      expect(writers.map(cmd => cmd.props.fileName)).to.deep.equal(['REST OData.duckdb', 'REST OData.duckdb']);
      expect(writers.map(cmd => cmd.props.tableName)).to.deep.equal(['Users', 'Orders']);
      const readers = request.body.script.commands.filter(cmd => cmd.functionName === 'restDataReader');
      expect(readers.map(reader => reader.props.endpoint)).to.deep.equal(['/Users', '/sales_orders']);
    });
  });

  it('starts advanced export with a REST connection ID and handles a late cancellation', () => {
    cy.intercept('POST', '**/runners/start', {
      delay: 500,
      body: { runid: '11111111-2222-4333-8444-555555555555' },
    }).as('startExport');
    cy.intercept('POST', '**/runners/cancel', {
      delay: 300,
      body: { state: 'ok', alreadyStopped: true },
    }).as('cancelExport');
    cy.contains('REST OData').click();
    cy.testid('RestApiContentWidget_entitySet_Users').rightclick();
    cy.contains('Export').trigger('mousemove');
    cy.contains('Export advanced...').click();
    cy.testid('SourceTargetConfig_storageType_target').select('csv');
    cy.testid('ImportExportTab_executeButton').click();
    cy.wait('@startExport').then(({ request }) => {
      const { commands, packageNames } = request.body.script;
      const reader = commands.find(cmd => cmd.functionName === 'restDataReader');
      expect(reader.props.conid).to.be.a('string').and.not.be.empty;
      expect(reader.props).not.to.have.property('connection');
      expect(packageNames).not.to.include('rest');
    });
    cy.testid('ImportExportTab_stopButton').should('not.have.class', 'disabled').dblclick();
    cy.wait('@cancelExport');
    cy.testid('ImportExportTab_executeButton').should('be.visible');
    cy.get('@cancelExport.all').should('have.length', 1);
  });

  it('keeps the DataGrid filter in advanced export column mappings', () => {
    cy.intercept('POST', '**/runners/start', { body: { errorMessage: 'Test stopped before export' } }).as('startFiltered');
    cy.contains('REST OData').click();
    cy.testid('RestApiContentWidget_entitySet_Users').rightclick();
    cy.contains('Export').trigger('mousemove');
    cy.contains('Export advanced...').click();
    cy.contains('(copy from source)').click();
    cy.testid('DataFilterControl_input_columnMap_0').type('>=2').blur();
    cy.get('#myModal input[value="OK"]').click();
    cy.contains(/\(\d+ columns\)/).click();
    cy.testid('DataFilterControl_input_columnMap_0').should('have.value', '>=2');
    cy.get('#myModal input[value="OK"]').click();
    cy.testid('ImportExportTab_executeButton').click();
    cy.wait('@startFiltered').then(({ request }) => {
      const mapping = request.body.script.commands.find(cmd => cmd.type === 'assignValue');
      expect(mapping.jsonValue[0].filter).to.equal('>=2');
    });
  });

  it('shows OData entity sets as tables when API info has no parsed metadata', () => {
    cy.intercept('POST', '**/rest-connections/get-api-info', {
      categories: [
        {
          name: 'EntitySet',
          endpoints: [
            { method: 'GET', path: '/Users', summary: 'Users', parameters: [] },
            { method: 'POST', path: '/Users', summary: 'Users', parameters: [] },
          ],
        },
        { name: 'Metadata', endpoints: [{ method: 'GET', path: '/$metadata', parameters: [] }] },
      ],
      servers: [{ url: 'http://localhost:3000/odata/' }],
    }).as('odataInfo');
    cy.intercept('POST', '**/rest-connections/execute', {
      status: 200,
      data: `<edmx:Edmx xmlns:edmx="http://docs.oasis-open.org/odata/ns/edmx">
        <edmx:DataServices><Schema Namespace="Test">
          <EntityType Name="User"><Property Name="name" Type="Edm.String"/></EntityType>
          <EntityContainer Name="Container"><EntitySet Name="Users" EntityType="Test.User"/></EntityContainer>
        </Schema></edmx:DataServices>
      </edmx:Edmx>`,
    }).as('odataMetadata');

    cy.contains('REST OData').click();
    cy.wait('@odataInfo');
    cy.testid('RestApiContentWidget_entitySet_Users').should('be.visible');
    cy.testid('RestApiContentWidget_categories').should('not.exist');
    cy.testid('RestApiContentWidget_entitySet_Users').rightclick();
    cy.contains('Export').trigger('mousemove');
    cy.contains('Export advanced...').click();
    cy.testid('ImportExportConfigurator_columns_Users').click();
    cy.wait('@odataMetadata').its('request.body.endpoint').should('eq', '/$metadata');
    cy.testid('ColumnMapModal_sourceName').should('have.text', 'name');
    cy.get('#myModal tbody input[type="text"]').last().should('have.value', 'name');
    cy.get('#myModal input[value="OK"]').click();
    cy.testid('RestApiContentWidget_expand_Users').click();
    cy.wait('@odataMetadata').its('request.body.endpoint').should('eq', '/$metadata');
    cy.testid('RestApiContentWidget_column_Users_name').should('contain.text', 'name');
    cy.testid('RestApiContentWidget_search').type('missing');
    cy.testid('RestApiContentWidget_entitySet_Users').should('not.exist');
  });

  it('uses the parsed EDMX returned with OData API info without fetching it again', () => {
    cy.intercept('POST', '**/rest-connections/get-api-info', {
      categories: [
        {
          name: 'EntitySet',
          endpoints: [{ method: 'GET', path: '/Users', summary: 'Users', parameters: [] }],
        },
      ],
      odataMetadata: {
        entitySets: { Users: { name: 'Users', entityType: 'Test.User', navigationBindings: {} } },
        entityTypes: {
          'Test.User': {
            typeName: 'User',
            fullTypeName: 'Test.User',
            keyProperties: ['id'],
            stringProperties: ['name'],
            navigationProperties: [],
            properties: [
              { name: 'id', type: 'Edm.Int32', nullable: false },
              { name: 'name', type: 'Edm.String', nullable: true },
            ],
          },
        },
      },
    }).as('odataInfo');
    cy.intercept('POST', '**/rest-connections/execute').as('odataExecute');

    cy.contains('REST OData').click();
    cy.wait('@odataInfo');
    cy.testid('RestApiContentWidget_expand_Users').click();
    cy.testid('RestApiContentWidget_column_Users_id').should('contain.text', 'id');
    cy.testid('RestApiContentWidget_column_Users_name').should('contain.text', 'name');
    cy.testid('RestApiContentWidget_entitySet_Users').rightclick();
    cy.contains('Export').trigger('mousemove');
    cy.contains('Export advanced...').click();
    cy.testid('ImportExportConfigurator_columns_Users').click();
    cy.testid('ColumnMapModal_sourceName').should('have.length', 2).first().should('have.text', 'id');
    cy.testid('ColumnMapModal_sourceName').last().should('have.text', 'name');
    cy.testid('ColumnMapModal_selectAll').uncheck();
    cy.get('#myModal input[value="OK"]').should('have.class', 'disabled');
    cy.testid('ColumnMapModal_sourceSearch').type('NAM');
    cy.testid('ColumnMapModal_sourceName').should('have.length', 1).and('have.text', 'name');
    cy.testid('ColumnMapModal_selectAll').check();
    cy.get('#myModal tbody input[type="text"]').last().clear().type('full_name');
    cy.testid('ColumnMapModal_sourceSearch').clear();
    cy.testid('ColumnMapModal_use_id').should('not.be.checked');
    cy.testid('ColumnMapModal_use_name').should('be.checked');
    cy.testid('ColumnMapModal_selectAll').should('have.prop', 'indeterminate', true);
    cy.get('#myModal input[value="OK"]').click();
    cy.testid('ImportExportConfigurator_columns_Users').click();
    cy.get('#myModal tbody input[type="text"]').last().should('have.value', 'full_name');
    cy.testid('ColumnMapModal_use_id').should('not.be.checked');
    cy.get('@odataExecute.all').should('have.length', 0);
  });

  it('uses equality instead of contains for numeric and GUID OData columns', () => {
    cy.intercept('POST', '**/rest-connections/get-api-info', {
      categories: [{
        name: 'EntitySet',
        endpoints: [{ method: 'GET', path: '/Incidents', summary: 'Incidents', parameters: [] }],
      }],
      odataMetadata: {
        entitySets: { Incidents: { name: 'Incidents', entityType: 'Test.Incident', navigationBindings: {} } },
        entityTypes: {
          'Test.Incident': {
            typeName: 'Incident',
            fullTypeName: 'Test.Incident',
            properties: [
              { name: 'id', type: 'Edm.Guid', nullable: false },
              { name: 'approvalstage', type: 'Edm.Int32', nullable: true },
            ],
          },
        },
      },
    }).as('odataInfo');
    cy.intercept('POST', '**/rest-connections/execute', req => {
      if (req.body.parameters?.$filter) {
        req.alias = 'odataFiltered';
      }
      req.reply({ status: 200, data: { value: [{ id: '1', approvalstage: 809060002 }] } });
    });

    it('shows @odata.count in the data grid row status', () => {
      cy.intercept('POST', '**/rest-connections/get-api-info', {
        categories: [{
          name: 'EntitySet',
          endpoints: [{ method: 'GET', path: '/Incidents', summary: 'Incidents', parameters: [] }],
        }],
        odataMetadata: {
          entitySets: { Incidents: { name: 'Incidents', entityType: 'Test.Incident', navigationBindings: {} } },
          entityTypes: {
            'Test.Incident': {
              typeName: 'Incident',
              fullTypeName: 'Test.Incident',
              properties: [{ name: 'id', type: 'Edm.Guid', nullable: false }],
            },
          },
        },
      }).as('odataInfo');
      cy.intercept('POST', '**/rest-connections/execute', req => {
        req.reply({
          status: 200,
          data: { '@odata.count': 74752, value: [{ id: '513b637e-d92b-f011-8c4e-0017fa08c569' }] },
        });
      }).as('odataRows');

      cy.contains('REST OData').click();
      cy.wait('@odataInfo');
      cy.testid('RestApiContentWidget_entitySet_Incidents').click();
      cy.wait('@odataRows').its('request.body.parameters.$count').should('eq', true);
      cy.contains('Rows: 74,752').should('be.visible');
    });

    it('keeps hidden OData columns and sends only visible fields in select', () => {
      cy.intercept('POST', '**/rest-connections/get-api-info', {
        categories: [{
          name: 'EntitySet',
          endpoints: [{ method: 'GET', path: '/Incidents', summary: 'Incidents', parameters: [] }],
        }],
        odataMetadata: {
          entitySets: { Incidents: { name: 'Incidents', entityType: 'Test.Incident', navigationBindings: {} } },
          entityTypes: {
            'Test.Incident': {
              typeName: 'Incident',
              fullTypeName: 'Test.Incident',
              properties: [
                { name: 'id', type: 'Edm.Guid', nullable: false },
                { name: 'title', type: 'Edm.String', nullable: true },
                { name: 'prioritycode', type: 'Edm.Int32', nullable: true },
              ],
            },
          },
        },
      }).as('odataInfo');
      cy.intercept('POST', '**/rest-connections/execute', {
        status: 200,
        data: { value: [{ id: '1', title: 'Test', prioritycode: 1 }] },
      }).as('odataRows');

      cy.contains('REST OData').click();
      cy.wait('@odataInfo');
      cy.testid('RestApiContentWidget_entitySet_Incidents').click();
      cy.wait('@odataRows');
      cy.testid('ColumnManagerRow_checkbox_prioritycode').click();
      cy.wait('@odataRows').its('request.body.parameters.$select').should(
        'eq',
        'id,title'
      );
      cy.testid('ColumnManagerRow_checkbox_prioritycode').should('not.be.checked');
    });

    it('converts DateTimeOffset day filters to an OData time range', () => {
      cy.intercept('POST', '**/rest-connections/get-api-info', {
        categories: [{
          name: 'EntitySet',
          endpoints: [{ method: 'GET', path: '/Incidents', summary: 'Incidents', parameters: [] }],
        }],
        odataMetadata: {
          entitySets: { Incidents: { name: 'Incidents', entityType: 'Test.Incident', navigationBindings: {} } },
          entityTypes: {
            'Test.Incident': {
              typeName: 'Incident',
              fullTypeName: 'Test.Incident',
              properties: [{ name: 'createdon', type: 'Edm.DateTimeOffset', nullable: true }],
            },
          },
        },
      }).as('odataInfo');
      cy.intercept('POST', '**/rest-connections/execute', req => {
        if (req.body.parameters?.$filter) req.alias = 'odataFiltered';
        req.reply({ status: 200, data: { value: [{ createdon: '2025-08-20T22:12:44Z' }] } });
      });

      cy.contains('REST OData').click();
      cy.wait('@odataInfo');
      cy.testid('RestApiContentWidget_entitySet_Incidents').click();
      cy.testid('DataFilterControl_input_createdon').type('2025-08-20{enter}');
      cy.wait('@odataFiltered').its('request.body.parameters.$filter').should(
        'eq',
        '(createdon ge 2025-08-20T00:00:00.000Z and createdon lt 2025-08-21T00:00:00.000Z)'
      );
    });

    cy.contains('REST OData').click();
    cy.wait('@odataInfo');
    cy.testid('RestApiContentWidget_entitySet_Incidents').click();
    cy.testid('DataFilterControl_input_approvalstage').type('809060002{enter}');
    cy.wait('@odataFiltered').its('request.body.parameters.$filter').should(
      'eq',
      'approvalstage eq 809060002'
    );
    cy.testid('DataFilterControl_input_id').type(
      '513b637e-d92b-f011-8c4e-0017fa08c569{enter}'
    );
    cy.wait('@odataFiltered').its('request.body.parameters.$filter').should(
      'eq',
      "id eq 513b637e-d92b-f011-8c4e-0017fa08c569 and approvalstage eq 809060002"
    );
  });

  it('filters EntitySets by comma-separated search terms', () => {
    cy.intercept('POST', '**/rest-connections/get-api-info', {
      categories: [{
        name: 'EntitySet',
        endpoints: ['agent_message', 'agent2_users', 'products'].map(name => ({
          method: 'GET', path: `/${name}`, summary: name, parameters: [],
        })),
      }],
    }).as('odataInfo');

    cy.contains('REST OData').click();
    cy.wait('@odataInfo');
    cy.testid('RestApiContentWidget_search').type('message, agent2,');
    cy.testid('RestApiContentWidget_entitySet_agent_message').should('be.visible');
    cy.testid('RestApiContentWidget_entitySet_agent2_users').should('be.visible');
    cy.testid('RestApiContentWidget_entitySet_products').should('not.exist');
    cy.testid('RestApiContentWidget_entitySet_agent_message').find('.highlight').should('contain.text', 'message');
    cy.testid('RestApiContentWidget_search').clear().type('products');
    cy.testid('RestApiContentWidget_entitySet_products').should('be.visible');
    cy.testid('RestApiContentWidget_entitySet_agent_message').should('not.exist');
  });

  it('uses the shared database search options to find OData columns', () => {
    cy.intercept('POST', '**/rest-connections/get-api-info', {
      categories: [{
        name: 'EntitySet',
        endpoints: ['Users', 'Orders'].map(name => ({
          method: 'GET', path: `/${name}`, summary: name, parameters: [],
        })),
      }],
      odataMetadata: {
        entitySets: {
          Users: { name: 'Users', entityType: 'Test.User', navigationBindings: {} },
          Orders: { name: 'Orders', entityType: 'Test.Order', navigationBindings: {} },
        },
        entityTypes: {
          'Test.User': { typeName: 'User', fullTypeName: 'Test.User', properties: [{ name: 'email', type: 'Edm.String' }] },
          'Test.Order': { typeName: 'Order', fullTypeName: 'Test.Order', properties: [{ name: 'total', type: 'Edm.Decimal' }] },
        },
      },
    }).as('odataInfo');
    cy.window().then(win => win.localStorage.setItem('databaseObjectAppObjectSearchSettings2', JSON.stringify({
      pureName: true, schemaName: false, columnName: false, columnDataType: false,
      tableComment: true, columnComment: false, sqlObjectText: false, tableEngine: false, tablesWithRows: false,
    })));
    cy.reload();
    cy.contains('REST OData').click();
    cy.wait('@odataInfo');
    cy.testid('RestApiContentWidget_search').type('email,Orders');
    cy.testid('RestApiContentWidget_entitySet_Users').should('not.exist');
    cy.testid('RestApiContentWidget_entitySet_Orders').should('be.visible');
    cy.testid('RestApiContentWidget_searchMenuDropDown').click();
    cy.contains('Column name').click();
    cy.testid('RestApiContentWidget_entitySet_Users').should('be.visible');
    cy.testid('RestApiContentWidget_column_Users_email').should('be.visible');
    cy.testid('RestApiContentWidget_column_Users_email').find('.highlight').should('have.text', 'email');
    cy.testid('RestApiContentWidget_entitySet_Orders').should('be.visible');
  });

  it('keeps the entity set search visible while the list scrolls', () => {
    cy.intercept('POST', '**/rest-connections/get-api-info', {
      categories: [
        {
          name: 'EntitySet',
          endpoints: Array.from({ length: 100 }, (_, index) => ({
            method: 'GET',
            path: `/Table${index}`,
            summary: `Table${index}`,
            parameters: [],
          })),
        },
      ],
    }).as('odataInfo');

    cy.contains('REST OData').click();
    cy.wait('@odataInfo');
    cy.testid('RestApiContentWidget_search').should('be.visible').then($search => {
      const initialTop = $search[0].getBoundingClientRect().top;
      cy.testid('RestApiContentWidget_entitySets')
        .should($list => expect($list[0].scrollHeight).to.be.greaterThan($list[0].clientHeight))
        .scrollTo('bottom')
        .should($list => expect($list[0].scrollTop).to.be.greaterThan(0));
      cy.testid('RestApiContentWidget_search').should($input => {
        expect($input[0].getBoundingClientRect().top).to.be.closeTo(initialTop, 1);
        expect($input).to.be.visible;
      });

      it('refreshes the entity set model from the status bar', () => {
        let refreshed = false;
        cy.intercept('POST', '**/rest-connections/get-api-info', req => {
          const name = refreshed ? 'Products' : 'Users';
          req.reply({
            categories: [{ name: 'EntitySet', endpoints: [{ method: 'GET', path: `/${name}`, summary: name, parameters: [] }] }],
          });
        }).as('odataInfo');
        cy.intercept('POST', '**/rest-connections/refresh', req => {
          refreshed = true;
          req.reply({ categories: [] });
        }).as('refreshOData');

        cy.contains('REST OData').click();
        cy.wait('@odataInfo');
        cy.testid('RestApiContentWidget_entitySet_Users').should('be.visible');
        cy.testid('StatusBar_refreshEntitySets').click();
        cy.wait('@refreshOData');
        cy.wait('@odataInfo');
        cy.testid('RestApiContentWidget_entitySet_Products').should('be.visible');
        cy.testid('RestApiContentWidget_entitySet_Users').should('not.exist');
      });
    });
  });
});

describe('Advanced Export history', () => {
  it('finds and deletes a previous output without opening the original tab', () => {
    const runid = 'a4d45644-e741-4575-b643-2407470d10ee';
    const files = ['first.csv', 'second.csv'].map(name => ({
      name, runid, size: 12, completedAt: Date.now(), expiresAt: Date.now() + 86400000,
    }));
    cy.intercept('POST', '**/runners/export-history', {
      body: { files, limit: 10 * 1024 ** 3, retention: 86400000 },
    });
    cy.intercept('POST', '**/runners/delete-export', { body: { state: 'ok' } }).as('deleteOutput');
    cy.testid('TabsPanel_buttonNewObject').first().click();
    cy.testid('NewObjectModal_exportHistory').click();
    cy.testid('ExportHistoryModal_row').should('have.length', 2);
    cy.testid('ExportHistoryModal_search').type('second');
    cy.testid('ExportHistoryModal_row').should('have.length', 1).and('contain', 'second.csv');
    cy.testid('ExportHistoryModal_delete').click();
    cy.testid('ConfirmModal_okButton').click();
    cy.wait('@deleteOutput').its('request.body').should('include', { runid, name: 'second.csv' });
    cy.testid('ExportHistoryModal_search').clear();
    cy.testid('ExportHistoryModal_row').should('have.length', 1).and('contain', 'first.csv');
  });
});

describe('Advanced Export settings', () => {
  it('confirms changes to the shared export policy in Advanced configuration', () => {
    cy.intercept('POST', '**/runners/export-settings', {
      body: { hours: 24, minutes: 30, gib: 10, editable: true },
    });
    cy.intercept('POST', '**/runners/configure-exports', {
      body: { hours: 48, minutes: 30, gib: 10 },
    }).as('configureExports');
    cy.contains('REST OData').click();
    cy.testid('RestApiContentWidget_entitySet_Users').rightclick();
    cy.contains('Export').trigger('mousemove');
    cy.contains('Export advanced...').click();
    cy.testid('ImportExportTab_advanced').click();
    cy.testid('ExportSettings_hours').should('have.value', '24').clear().type('48');
    cy.testid('ExportSettings_apply').click();
    cy.testid('ConfirmModal_okButton').click();
    cy.wait('@configureExports').its('request.body').should('include', { hours: 48, minutes: 30, gib: 10 });
  });
});
