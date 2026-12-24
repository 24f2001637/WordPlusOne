import { launch } from "../src/server/server.ts";
import { openStore } from "../src/server/storage.ts";

// This preview deliberately ignores .env and external translation credentials.
delete process.env.GEMINI_API_KEY;
delete process.env.OPENAI_API_KEY;
delete process.env.TRANSLATE_URL;
process.env.AI_REFEREE = "off";
const server = await launch(
  Number(process.env.QA_PORT || 3100),
  true,
  undefined,
  undefined,
  "127.0.0.1",
  Date.now,
  undefined,
  openStore(".data/preview.sqlite"),
);
process.once("SIGINT", server.close);
process.once("SIGTERM", server.close);
console.log("Word+1 local playtest · player-judged challenges · " + server.url);
