import eslint from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      // These live-stack diagnostics are intentionally excluded from the
      // compiled app too; they will be tightened in a separate tooling pass.
      'src/scripts/test-*.ts',
      'src/scripts/verify-db.ts',
    ],
  },
  eslint.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-namespace': ['error', { allowDeclarations: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // Tenancy: services take the organization from the request context, never from a constant, and never see
    // the unscoped client.
    files: ['src/**/*.ts'],
    ignores: [
      'src/**/*.test.ts',
      'src/**/*.itest.ts',
      'src/tenancy/**',
      'src/scripts/**',
      'src/config/database.ts',
      'src/middleware/auth.middleware.ts',
      'src/middleware/tenant.middleware.ts',
    ],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "ImportSpecifier[imported.name='DEFAULT_ORGANIZATION_ID']",
          message: 'Use currentOrganizationId(). Only the request resolver, the token fallback, job fallbacks and scripts name the default organization.',
        },
        {
          selector: "ImportSpecifier[imported.name='unscopedPrisma']",
          message: 'Services use the scoped `prisma`. The unscoped client is for platform tooling.',
        },
        { selector: "NewExpression[callee.name='PrismaClient']", message: 'Use the scoped client from config/database.' },
        {
          selector: 'MemberExpression[property.name=/^\\$(queryRaw|executeRaw)Unsafe$/]',
          message: 'Use the tagged $queryRaw / $executeRaw, filtered by organizationId (tenancy/raw-sql-guard.test.ts).',
        },
      ],
    },
  },
);
