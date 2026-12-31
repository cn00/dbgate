describe('Cypress example site', () => {
  it('opens the actions page from the type link', () => {
    cy.visit('https://example.cypress.io');
    cy.contains('a', 'type').click();
    cy.url().should('include', '/commands/actions');
  });
});
