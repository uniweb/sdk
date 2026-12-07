import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The agent panel ships JSX, which a foundation's build compiles with React's automatic runtime,
  // as it compiles kit's.
  esbuild: {
    jsx: 'automatic',
  },
  test: {
    include: ['tests/**/*.test.{js,jsx}'],
  },
})
