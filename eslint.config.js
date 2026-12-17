import tseslint from 'typescript-eslint';

/**
 * 架构分层依赖规则（对应 doc/architecture.md §6）：
 * - src/core/** 保持纯逻辑，禁止依赖 xviewer、three、render、ui
 * - src/ui/** 只能通过 app 层（Commands / UIStore / EventBus）与平台层交互，禁止直接深入 core 或渲染库
 */
export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'public/**', 'ui/**', 'output/**'],
  },
  ...tseslint.configs.recommended,
  {
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@xviewer.js/*', 'three', 'three/*'],
              message: '核心层（src/core）禁止引用渲染框架 @xviewer.js 或 three.js。',
            },
            {
              group: ['**/render/**', '../render/**', '../../render/**', '**/ui/**', '../ui/**', '../../ui/**'],
              message: '核心层（src/core）禁止反向依赖 render/ 或 ui/。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/ui/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@xviewer.js/*', 'three', 'three/*'],
              message: '界面层（src/ui）禁止直接依赖渲染引擎，请通过 app/Commands 或 UIStore 通信。',
            },
            {
              group: ['**/core/**', '../core/**', '../../core/**'],
              message: '界面层（src/ui）禁止直接引用 core/ 内部实现，请通过 app/ 接口交互。',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts', 'tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_' }],
    },
  },
];
