# Slack Bot Demo

> **Walkthrough:** [Slack Bot](https://hot.dev/docs/demos/slack-bot) in the Hot docs covers setup, both modes, the Agent Graph, and deploying.

An AI-powered Slack bot built entirely in Hot as a `SlackBot` agent. It answers messages in one dedicated channel, using recent channel messages as context.

**Dual-mode architecture:** polling in local development, real-time Slack Events API webhooks in production.

## Features

- **A Hot agent**: every handler declares `agent: SlackBot`, so the Hot App shows the bot's graph, runs, and health on one agent dashboard
- **Multi-provider AI**: switch providers and models live in Slack with `!ai claude`, `!ai opus`, `!ai haiku`, `!ai gpt`, `!ai gpt-mini`, `!ai grok`, or `!ai gemini`
- **Dual-mode**: polling (local dev) or webhooks (production)
- **Conversation context**: reads recent channel history before replying
- **One reply per message**: a per-channel handled mark stops repeat replies, even when a slow model call overlaps the next poll
- **One handler per command**: `!ai`, `!ai <name>`, and chat replies each run in their own event handler
- **Fast webhook acks**: the webhook queues each message as an event and returns right away, so Slack doesn't retry
- **Signature verification**: every webhook request is checked against your Slack signing secret

## Quick Start

### 1. Create a Slack App

1. Go to [https://api.slack.com/apps](https://api.slack.com/apps)
2. Click **Create New App** → **From scratch**
3. Add **Bot Token Scopes** under OAuth & Permissions:
   - `channels:history`: read messages from public channels
   - `channels:read`: get channel info
   - `chat:write`: post messages
   - `groups:history`: read messages from private channels *(only if your bot channel is private)*
4. Install the app to your workspace
5. Copy the **Bot User OAuth Token** (`xoxb-...`)
6. Invite the bot to a channel: `/invite @YourBotName`

### 2. Run the Dev Server

```bash
cd slack-bot
hot dev --open
```

This starts the Hot Dev runtime locally and opens the Hot App at `http://localhost:4680`.

### 3. Set Context Variables

Hot Dev uses **context variables** for configuration and secrets. In the local Hot App, go to **Context Variables** and set:

| Key | Value |
|-----|-------|
| `slack.api.key` | Your Bot User OAuth Token (`xoxb-...`) |
| `slack.channel.id` | The channel ID (`C...`) |
| `anthropic.api.key` | Your Anthropic API key |

Other providers turn on when their key is set: `openai.api.key`, `xai.api.key`, or `gemini.api.key`. Until then, `!ai` lists them with the key to add, and a reply from an unconfigured provider says the same.

### 4. Test It

Run the unit tests first:

```bash
hot test
```

While `hot dev` is running, the bot polls the channel every 15 seconds. Trigger an immediate check:

```bash
hot eval 'send("slack-bot:check")'
```

Type a message in your Slack channel and wait for the bot to reply.

### 5. Deploy to Production

To deploy to [Hot Dev Cloud](https://hot.dev), you need an API key:

1. Create an account at [app.hot.dev](https://app.hot.dev)
2. Go to **API Keys** and create a new key
3. Set it in your terminal or in a `.env` file in the project root:

```bash
export HOT_API_KEY=your-api-key-here
```

Set context variables at [app.hot.dev](https://app.hot.dev) → **Context Variables**: the same keys as local, plus `slack.signing.secret`, the Signing Secret under **Basic Information** in your Slack app. Set it before you enable Event Subscriptions, because the webhook verifies Slack's URL check too.

Before deploying, comment out the `schedule` line in the polling handler. Webhooks handle messages in real time:

```hot
check-channel-poll
meta {
    agent: SlackBot,
    doc: "Local dev trigger. Reads the channel and queues messages newer than the handled mark.",
    // schedule: "every 15 seconds",  // comment out scheduled polling in Hot Dev Cloud in favor of webhooks + Slack Events API
    on-event: "slack-bot:check",
    sends: [{event: "slack-bot:message", doc: "Each new !ai command, then the latest chat message"}],
}
fn (event) { ... }
```

Then deploy:

```bash
hot deploy
```

Once deployed, configure the Slack Events API:

1. Go to your Slack app → **Event Subscriptions** → Enable
2. Set the **Request URL** to your webhook endpoint (find it at [app.hot.dev/webhooks](https://app.hot.dev/webhooks))
3. Subscribe to **Bot Events**:
   - `message.channels`: messages in public channels
   - `message.groups`: messages in private channels *(only if your bot channel is private; requires `groups:history`)*
4. Save changes. Slack will prompt you to reinstall the app to pick up the new event permissions.

> **Note:** Subscribing to an event locks its required scope. You can't remove the scope until you remove the event subscription first.

## Switching AI Providers

Type `!ai` commands directly in the Slack channel to pick a provider or a specific model:

| Command | Model |
|---------|-------|
| `!ai` | Show current model and all options |
| `!ai claude` or `sonnet` | claude-sonnet-5-5 |
| `!ai opus` | claude-opus-5-5 |
| `!ai haiku` | claude-haiku-5-5 |
| `!ai gpt` or `gpt-5.2` | gpt-5.2 |
| `!ai gpt-mini` | gpt-5-mini |
| `!ai grok` | grok-4.3 |
| `!ai gemini` | gemini-3.8-flash |

The bot scans the last 100 messages for the most recent `!ai` selection and uses that provider and model for later replies. If it finds none, it uses Claude Sonnet.

The selection lives in the channel's chat history, so it needs no stored state.

## Architecture

```
Local Dev (polling):                      Production (webhooks):

  schedule (every 15s)                      Slack Events API
  or slack-bot:check                               │
         │                                         ▼
         ▼                                  on-slack-event
  check-channel-poll                          ├─ verify signature
    ├─ read the last 2 min                    ├─ answer URL verification
    ├─ keep messages newer than               ├─ ignore Slack retries
    │  the channel's handled mark             └─ keep bot-channel messages
    └─ claim them with put-if                          │
         │                                             │
         └──────────► slack-bot:message ◄──────────────┘
                              │
                              ▼
                        route-message
                              │
           ┌──────────────────┴────┬───────────────────┐
           ▼                       ▼                   ▼
 slack-bot:list-models  slack-bot:switch-model  slack-bot:reply
           │                       │                   │
           ▼                       ▼                   ▼
      list-models            switch-model      reply-to-message
                                               ├─ detect-selection (last 100 msgs)
                                               ├─ fetch-context (last 20 msgs)
                                               └─ ask-ai → post reply
```

All six handlers belong to the `SlackBot` agent. Its config (default model, system prompt, context size, poll window) is the `slack-bot` instance at the top of `bot.hot`.

## How Dual-Mode Works

- **Local dev** (`hot dev`): every 15 seconds the poll reads the channel, claims messages newer than the handled mark, and queues each `!ai` command plus the latest chat message.
- **Production** (`hot deploy`): the webhook verifies each Slack request, queues the message, and returns within Slack's 3-second limit.

Both modes queue `slack-bot:message`, so everything after that is shared. The handled mark is one entry per channel in the `slack-bot-state` store, written with `put-if` so concurrent handlers can't overwrite each other. If you leave polling on in production, it skips messages the webhook has already picked up.

Events are delivered at least once, so `route-message` also reserves each message with `put-if-missing` before routing it. A redelivered or doubly queued message is dropped there and never reaches the model twice.

## Default Model

To change the fallback (when no `!ai` command is found in history), edit `default-selection` in the `slack-bot` agent config in `bot.hot`:

```hot
slack-bot SlackBot({
  default-selection: {service: AiService.Anthropic, model: "claude-sonnet-5-5"},
  system: "...",  // the full system prompt is in bot.hot
  context-messages: 20,
  poll-window-ms: 120000,
})
```

Make sure the matching API key is set in your context variables.
