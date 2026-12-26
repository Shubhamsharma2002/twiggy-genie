import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In dev, proxy API + MCP to the Express backend. In production Express serves the built files itself.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000', '/mcp': 'http://localhost:4000' } },
});
