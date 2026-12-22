import { prompt } from "./donate/prompt.json";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./",
  plugins: [{
    name: "donate-prompt",
    transformIndexHtml(html) {
      const text = prompt.replaceAll("&", "&amp;").replaceAll("<", "&lt;");
      return html.replace("{{donatePrompt}}", () => text.replace("/agent.md", "/<wbr>agent.md"));
    },
  }],
  build: { rollupOptions: { input: ["index.html", "donate/index.html"] } },
});
