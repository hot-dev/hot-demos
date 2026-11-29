import { HotClient } from "@hot-dev/sdk";
import { createHotProxyRoute } from "@hot-dev/sdk/proxy";

const hot = new HotClient({
  baseUrl: process.env.HOT_API_URL || "http://localhost:4681",
  token: process.env.HOT_API_KEY ?? "",
});

export const POST = createHotProxyRoute(hot, {
  allowEventTypes: ["personal-agent:*", "team-agent:*"],
  // Local single-user demo reuses the browser's streamId across turns.
  // In production multi-user apps, pass a predicate that checks stream ownership
  // alongside an `authorize` hook.
  allowStreamId: true,
  onMissingToken: () =>
    new Response(
      JSON.stringify({
        error:
          "HOT_API_KEY is not set. Create an API key in the Hot App (API Keys → Create API Key) and add HOT_API_KEY to .env.",
      }),
      {
        status: 500,
        headers: { "Content-Type": "application/json" },
      },
    ),
});
