const { defineConfig } = require('cypress');

module.exports = defineConfig({
  e2e: {
    specPattern: 'cypress/examples/*.cy.js',
    supportFile: false,
  },
});
