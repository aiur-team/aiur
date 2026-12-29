import { prompt as workflowPrompt } from "./public/directory.json";
import { prompt as donatePrompt } from "./donate/prompt.json";
import { defineConfig } from "vite";
import { plan } from "./public/build/snapshot.json";

const scope = [plan.sha, ...plan.tickets.map(ticket => ticket.n)].join("/");

const escapeText = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;");

export default defineConfig({
  base: "./",
  define: { __PUBLIC_PLAN__: JSON.stringify(scope) },
  build: { rollupOptions: { input: ["index.html", "dashboard/index.html"] } },
  plugins: [{
    name: "static-prompts",
    transformIndexHtml(html) {
      // Keep both invitations readable even when the directory request fails.
      return html
        .replace("{{workflowPrompt}}", () => escapeText(workflowPrompt))
        .replace("{{donatePrompt}}", () => escapeText(donatePrompt));
    },
  }],
});
