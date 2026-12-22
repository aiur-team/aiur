import { prompt as workflowPrompt } from "./public/directory.json";
import { prompt as donatePrompt } from "./donate/prompt.json";
import { defineConfig } from "vite";

const escapeText = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export default defineConfig({
  base: "./",
  plugins: [{
    name: "static-prompts",
    transformIndexHtml(html) {
      // Keep both invitations readable even when the directory request fails.
      return html
        .replace("{{workflowPrompt}}", () => escapeText(workflowPrompt))
        .replace("{{donatePrompt}}", () => escapeText(donatePrompt).replace("/agent.md", "/<wbr>agent.md"));
    },
  }],
  build: { rollupOptions: { input: ["index.html", "donate/index.html"] } },
});
