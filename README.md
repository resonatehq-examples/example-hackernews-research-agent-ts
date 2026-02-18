# Hacker News Research Agent (TypeScript + Resonate)

A durable Hacker News monitoring agent built with [Resonate](https://resonatehq.io) and TypeScript. Continuously scans for content matching your keywords and uses AI to evaluate relevance — surviving restarts without losing progress or re-processing stories.

## The distributed systems problem this solves

Scanning an external API, calling an AI model for each result, and notifying on findings are all steps that can fail independently. In a naive implementation, a crash mid-scan means you lose track of where you were: stories might be re-analyzed, notifications might be sent twice, or results might be lost entirely.

Resonate turns the entire scan into a **durable workflow**. Every step is checkpointed — the HN fetch, each AI analysis, the notification. If the process crashes, it resumes from the last successful checkpoint.

Deduplication across scan rounds works through Resonate's replay mechanism: when the workflow recovers, it replays the generator and returns cached results for completed steps. The `seenIds` set rebuilds itself correctly in order — no external database needed.

## Features

- **Durable execution** — survives crashes and restarts, resumes mid-scan
- **Deduplication** — stories analyzed in previous rounds are skipped, rebuilt through Resonate replay
- **Durable sleep** — the interval between rounds is a checkpoint; a restart during sleep resumes the sleep rather than triggering an immediate scan
- **AI-powered analysis** — GPT-4o-mini evaluates relevance and summarizes findings
- **Multi-keyword support** — monitor multiple topics in a single agent
- **Slack notifications** — optional webhook for interesting findings
- **No external database** — Resonate's promise store is the only state you need

## Quick Start

### 1. Prerequisites

- Node.js 18+
- Resonate Server running locally (`resonate serve`)
- OpenAI API key

### 2. Install

```bash
npm install
```

### 3. Configure

```bash
cp .env.example .env
# Edit .env with your settings
```

**Required:**
- `OPENAI_API_KEY` — your OpenAI API key

**Optional:**
- `HN_KEYWORDS` — comma-separated topics to monitor (default: `AI`)
- `SLACK_WEBHOOK` — Slack incoming webhook URL
- `SCAN_INTERVAL_MS` — milliseconds between scan rounds (default: `3600000`)
- `RELEVANCE_THRESHOLD` — minimum AI score (1–10) to count as interesting (default: `7`)

### 4. Start Resonate Server

```bash
resonate serve
```

### 5. Run the agent worker

```bash
npm run worker
```

### 6. Invoke a scan

In a separate terminal, trigger a one-time scan:

```bash
resonate invoke scan-1 --func scanKeyword --arg "distributed systems"
```

Or start the continuous monitoring loop:

```bash
resonate invoke monitor-1 --func monitorHackerNews
```

## How It Works

```
monitorHackerNews()           ← owns seenIds, sleeps durably between rounds
  └─ scanKeyword() × keywords
       ├─ searchHackerNews()  ← fetch from HN Algolia API        (checkpoint)
       ├─ analyzeStory() × N  ← AI relevance scoring per story   (checkpoint)
       └─ notifyFindings()    ← console + optional Slack         (checkpoint)
```

`seenIds` is a plain `Set<string>`. Resonate makes it durable: on replay, each
`yield* ctx.run()` returns its cached result, so the set rebuilds in the same
order — correctly excluding already-processed stories.

## Code Structure

```
src/
├── index.ts    # Entry point, configuration, function registration
├── agent.ts    # All workflow and step function logic
└── types.ts    # Type definitions
```

## Example Output

```
🤖 Hacker News Monitor Started
📡 Keywords: distributed systems, durable execution
⏰ Scan interval: 60 minutes
🎯 Relevance threshold: 7/10

🔍 Scanning HN for: "distributed systems"
📚 30 stories found, 12 new

🎯 Found 2 interesting stories about "distributed systems":

  📰 Building Reliable Distributed Systems at Scale
     Relevance: 9/10
     A deep dive into how Stripe handles distributed coordination...
     🔗 https://news.ycombinator.com/item?id=39847819

✅ Round complete (4523ms)
```

## License

MIT
