import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { startKoreanSearch } from "./search.ts";
import { startTranslation } from "./translate.ts";

export default definePluginApp((app) => {
  app.contentScripts.register({ id: "translate", mount: startTranslation });
  app.contentScripts.register({ id: "korean-search", mount: startKoreanSearch });
});
