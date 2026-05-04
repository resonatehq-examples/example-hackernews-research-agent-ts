<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/banner-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="./assets/banner-light.png">
    <img alt="Hacker News Research Agent — Resonate example" src="./assets/banner-dark.png">
  </picture>
</p>

# Hacker News Research Agent (TypeScript + Resonate)

A durable Hacker News monitoring agent built with [Resonate](https://resonatehq.io) and TypeScript. Continuously scans for content matching your keywords, uses an LLM to rank relevance, and survives restarts mid-scan without re-doing work.

## The distributed systems problem this solves

Scanning an external API, calling an LLM for each result, and posting notifications are all steps that can fail independently. In a naive implementation, a crash mid-scan means you lose track of where you were: stories get re-analyzed, notifications fire twice, or results drop on the floor.

Resonate turns the entire scan into a **durable workflow**. Every step is checkpointed — the HN fetch, each LLM call, the notification. If the process crashes, it resumes from the last successful checkpoint.

Deduplication across scan rounds works through Resonate's replay mechanism. When the monitor loop recovers, each completed `scanKeyword` call returns its cached result, so the `seenIds` set rebuilds itself deterministically. The promise store IS the state store — no external database.

## Features

- **Durable execution** — survives crashes and restarts, resumes mid-scan
- **Deduplication via replay** — stories analyzed in prior rounds are skipped automatically
- **Durable sleep** — the interval between rounds is a checkpoint; a restart during sleep resumes the sleep rather than triggering an immediate scan
- **LLM-powered analysis** — `gpt-4o-mini` ranks relevance and summarizes findings
- **Multi-keyword support** — monitor several topics in a single worker
- **Optional Slack notifications** — webhook fires when interesting stories appear

## Quick Start

### 1. Prerequisites

- Node.js 18+
- [Resonate Server](https://github.com/resonatehq/resonate) running locally
- OpenAI API key

### 2. Install

```bash
npm install
```

### 3. Configure

```bash
cp .env.example .env
# edit .env with your settings
```

**Required:**
- `OPENAI_API_KEY` — your OpenAI API key

**Optional:**
- `HN_KEYWORDS` — comma-separated topics to monitor (default: `AI`)
- `SLACK_WEBHOOK` — Slack incoming webhook URL
- `SCAN_INTERVAL_MS` — ms between scan rounds (default: `3600000` = 1 hour)
- `RELEVANCE_THRESHOLD` — minimum LLM score (1–10) to count as interesting (default: `7`)

### 4. Start the Resonate server

```bash
resonate dev
```

### 5. Run the agent worker

```bash
npm run worker
```

### 6. Invoke

In a separate terminal, run a one-time scan:

```bash
resonate invoke scan-1 --func scanKeyword --arg "distributed systems"
```

Or start the continuous monitor loop:

```bash
resonate invoke monitor-1 --func monitorHackerNews
```

## How It Works

```
monitorHackerNews()           ← owns seenIds, sleeps durably between rounds
  └─ scanKeyword() × keywords
       ├─ searchHackerNews()  ← fetch from HN Algolia API       (checkpoint)
       ├─ analyzeStory() × N  ← LLM relevance scoring per story (checkpoint)
       └─ notifyFindings()    ← console + optional Slack        (checkpoint)
```

Each `yield* ctx.run(...)` is a durable checkpoint. On crash-recovery, Resonate replays the generator and returns cached results for completed steps — so `seenIds` rebuilds in the same order it was built before the crash.

`scanKeyword` is also safe to invoke on its own: it accepts an optional `seenIds: string[]` (defaults to `[]`), so passing just the keyword via the CLI works. `monitorHackerNews` calls it with `Array.from(seenIds)` under the hood.

### Limits

The `seenIds` set lives in worker memory and grows unbounded — every story ID from every prior round is retained. Replay cost on restart grows with it, since Resonate walks the durable log to rebuild state. That's fine for demos and modest workloads; long-running production monitors would want to bound the window (drop IDs older than N rounds) or snapshot state externally.

Slack delivery is at-least-once — `notifyFindings` wraps the webhook POST in a single `ctx.run`, so duplicate notifications are possible on retry.

### Registering dependencies

The OpenAI client and config live in the ephemeral world. They're injected into durable functions via Resonate dependencies:

```ts
resonate.setDependency('openai', openai);
resonate.setDependency('config', config);
```

Inside a generator, fetch them with `ctx.getDependency<OpenAI>('openai')`. This keeps the durable functions free of unserializable closures and makes them portable across workers.

## Code Structure

```
src/
├── index.ts    # entry point: config, dependency injection, registration
├── agent.ts    # durable workflow + step functions
└── types.ts    # shared types
```

## Example Output

```
🤖 Hacker News Monitor Started
📡 Keywords: distributed systems, durable execution
⏰ Scan interval: 60 minutes
🎯 Relevance threshold: 7/10

🎯 Found 3 interesting stories about "distributed systems":

  📰 Jepsen: Distributed Systems Safety Analysis
     Relevance: 9/10
     The Jepsen project focuses on the safety analysis of distributed systems...
     🔗 https://news.ycombinator.com/item?id=10423604
     📎 http://jepsen.io/
```

## License

Apache 2.0
