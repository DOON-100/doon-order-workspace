export const domainCases = {
  projects: [
    'customer-project-prospect', 'customer-project', 'customer-project-entry', 'customer-project-original-documents',
    'customer-project-task-review', 'customer-project-finance', 'customer-project-finance-entry',
    'customer-project-assignment-roster', 'customer-project-recycle',
  ],
  engineering: ['engineering-drawing', 'engineering-sop'],
  materials: ['acetate-bom', 'acetate-materials'],
  purchasing: ['purchase', 'kingdee-pending', 'kingdee-readonly'],
  quotes: [
    'ie-quote-source', 'ie-source-process', 'ie-source-rfq', 'ie-production-bom', 'ie-desk-management', 'ie-desk-table-sync',
    'ie-quote-editor-access', 'ie-quote-calculation', 'ie-material-checklist', 'ie-quote-manual',
    'ie-quote-attachment-handoff', 'customer-quote-ie', 'ie-quote-workbook-api', 'ie-quote-change-log',
    'ie-quote-grid', 'ie-material-names', 'ie-quote-notification', 'srm',
  ],
};

export async function* domainTests(domain) {
  for (const name of domainCases[domain]) {
    const file = `../cases/${domain}/${name}-cases.mjs`;
    const cases = await import(file);
    const tests = Object.entries(cases).filter(([key]) => key.startsWith('test'));
    if (!tests.length) throw new Error('No test cases exported by ' + file);
    for (const [, test] of tests) yield {name, test};
  }
}
