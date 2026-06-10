import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // GH_PAGES=1 npm run build → built for https://dested.github.io/fabletest-mapviewer/
  base: process.env.GH_PAGES ? '/fabletest-mapviewer/' : '/',
})
