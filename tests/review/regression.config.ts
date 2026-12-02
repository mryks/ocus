import config from './playwright.config'
export default { ...config, testDir: '../e2e', testMatch: 'cbt.spec.ts' }
