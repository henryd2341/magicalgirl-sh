import { createApp } from "vue";
import App from "./App.vue";
import { initializePersistentChatRuntime } from "./persistence/persistenceBootstrap";
import { router } from "./router";
import { pinia } from "./stores";
import { skillRegistry } from "./orchestrator/skillRegistry";
import { useSkillStore } from "./stores/skillStore";
import { registerChallengeBossProfiles } from "./engine/battle/boss/profiles/registerChallengeBossProfiles";
import { handleHiddenChallengeDownload } from "./app/hiddenChallengeDownload";
import { registerPwa } from "./app/pwaRuntime";
import "./styles/index.scss";
import "./styles/tailwind.css";
import "@fortawesome/fontawesome-free/css/all.min.css";

handleHiddenChallengeDownload();
void registerPwa();

const builtinSkillModules = import.meta.glob<string>(
  "./content/agentSkills/**/SKILL.md",
  { query: "?raw", import: "default", eager: true },
);

async function bootstrapApp() {
  registerChallengeBossProfiles();
  skillRegistry.loadBuiltinSkills(builtinSkillModules);

  let persistenceMode: "opfs" | "memory" | "failed" = "failed";
  try {
    const { initResult } = await initializePersistentChatRuntime();
    persistenceMode = initResult.sqliteCapabilities?.storageMode ?? "memory";
  } catch (error) {
    console.error("Database initialization failed", error);
  }

  const app = createApp(App, { persistenceMode }).use(pinia).use(router);
  useSkillStore().loadSkills();
  app.mount("#app");
}

void bootstrapApp();
