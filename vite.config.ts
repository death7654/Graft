import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
// @ts-ignore Node built-ins are available to Vite, not the webview.
import {createRequire} from 'node:module';
// @ts-ignore Build-only dependency.
import {readFileSync,readdirSync} from 'node:fs';
// @ts-ignore Build-only dependency.
import {dirname,join} from 'node:path';

const mediaDir=join(dirname(createRequire(import.meta.url).resolve('blockly')),'media');
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react(),{
    name:'local-blockly-graphics',
    apply:'build',
    buildStart(){
      for(const name of readdirSync(mediaDir)){
        if(!/\.(png|svg|gif|cur)$/.test(name))continue;
        this.emitFile({type:'asset',fileName:'blockly-media/'+name,source:readFileSync(join(mediaDir,name))});
      }
    },
  }],
  worker: {format:"es"},

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
