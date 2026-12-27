module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.ts'],
  collectCoverageFrom: ['src/**/*.ts', '!src/index.ts', '!src/mcp/server.ts'],
  coverageThreshold: { global: { statements: 90, branches: 80, functions: 90, lines: 90 } },
};
