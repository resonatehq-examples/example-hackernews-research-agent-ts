# Hacker News Research Agent (Resonate)

A production-ready, durable Hacker News monitoring agent built with [Resonate](https://www.resonatehq.io/). Automatically discovers and analyzes interesting content based on your keywords.

## Why This Matters

This is a **cleaner, simpler alternative to DBOS's implementation** of the same concept. Compare for yourself:

- **Less boilerplate**: 3 files vs. 6 files
- **Cleaner code**: Natural async/await with `yield*` for durability
- **No decorators**: Just TypeScript generator functions
- **Same durability**: Full fault tolerance and resume capability
- **More features**: Built-in scheduling, deduplication, and monitoring

## Features

✅ **Durable execution** - Survives crashes and restarts
✅ **Smart deduplication** - Never analyzes the same story twice
✅ **AI-powered analysis** - GPT-4 determines what's actually interesting
✅ **Scheduled monitoring** - Runs automatically at configurable intervals
✅ **Multi-keyword support** - Track multiple topics simultaneously
✅ **Slack notifications** - Get notified when interesting content is found
✅ **One-shot mode** - Run a single scan instead of continuous monitoring

## Quick Start

### 1. Prerequisites

- Node.js 18+
- PostgreSQL running locally or remotely
- OpenAI API key

### 2. Install

```bash
npm install
```

### 3. Setup Database

```bash
# Create database
createdb hackernews_agent

# Or using the helper script
npm run db:setup
```

### 4. Configure

```bash
cp .env.example .env
# Edit .env with your settings
```

**Required variables:**
- `OPENAI_API_KEY` - Your OpenAI API key
- `DATABASE_URL` - PostgreSQL connection string

**Optional variables:**
- `HN_KEYWORDS` - Comma-separated keywords to monitor (default: "AI")
- `SLACK_WEBHOOK` - Slack webhook URL for notifications
- `SCAN_INTERVAL_MS` - How often to scan in milliseconds (default: 1 hour)
- `RELEVANCE_THRESHOLD` - Minimum score (1-10) to notify (default: 7)

### 5. Run

**Continuous monitoring mode** (runs forever, scanning at intervals):
```bash
npm start
```

**Single scan mode** (run once and exit):
```bash
npm run once
```

## How It Works

### Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                      Resonate Runtime                        │
│  ┌──────────────────────────────────────────────────────┐   │
│  │  monitorHackerNews() - Main durable workflow         │   │
│  │                                                       │   │
│  │  Loop:                                                │   │
│  │    → scanKeyword() for each keyword                   │   │
│  │         → searchHackerNews()                          │   │
│  │         → hasProcessedStory() (check DB)              │   │
│  │         → analyzeStory() (AI analysis)                │   │
│  │         → markStoryProcessed() (update DB)            │   │
│  │         → notifyFindings() (console/Slack)            │   │
│  │    → sleep(scanIntervalMs)                            │   │
│  │                                                       │   │
│  └──────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
          ↓                                    ↓
    PostgreSQL                             OpenAI API
  (deduplication)                       (content analysis)
```

### Durability

Every operation marked with `yield* ctx.run()` is durable:
- If the process crashes, Resonate resumes from the last successful operation
- No duplicate API calls (important for OpenAI costs!)
- No re-processing of already-analyzed stories

### Deduplication

Stories are tracked in PostgreSQL:
```sql
CREATE TABLE processed_stories (
  story_id VARCHAR(255) PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT,
  processed_at TIMESTAMP DEFAULT NOW(),
  relevance_score INTEGER,
  was_interesting BOOLEAN
);
```

Once a story is processed, it's never analyzed again.

## Code Structure

```
src/
├── index.ts      # Entry point, configuration, CLI
├── agent.ts      # Core workflows and business logic (200 LOC)
└── types.ts      # Type definitions
```

**That's it.** Three files. Compare this to frameworks that require:
- Separate workflow files
- Decorator configuration
- Complex initialization
- Multiple abstraction layers

## Example Output

```
🚀 Starting Hacker News Monitor

📡 Monitoring keywords: AI, Rust
⏰ Scan interval: 60 minutes
🎯 Relevance threshold: 7/10

🔍 Scanning HN for: "AI"
📚 Found 30 stories
📊 12 new stories to analyze

🎯 Found 2 interesting stories about "AI":

📰 New AI Model Achieves Human-Level Performance on Complex Tasks
   Relevance: 9/10
   Researchers have developed a novel architecture that combines
   transformer models with symbolic reasoning...
   🔗 https://news.ycombinator.com/item?id=39847819
   📎 https://arxiv.org/abs/2024.00123

📰 The Hidden Costs of Running AI in Production
   Relevance: 8/10
   A detailed breakdown of the infrastructure and operational costs
   for serving LLMs at scale...
   🔗 https://news.ycombinator.com/item?id=39847820

✅ Notified via Slack
✅ Scan complete (4523ms)
```

## Configuration Examples

### Monitor AI and Web Development
```bash
export HN_KEYWORDS="AI,React,TypeScript,WebAssembly"
npm start
```

### High-frequency, lower threshold
```bash
export SCAN_INTERVAL_MS=900000     # 15 minutes
export RELEVANCE_THRESHOLD=6       # Lower threshold
npm start
```

### One-time research scan
```bash
export HN_KEYWORDS="Rust async,Rust performance"
npm run once
```

## Comparison with DBOS

| Feature | Resonate | DBOS |
|---------|----------|------|
| **Files** | 3 | 6 |
| **Core LOC** | ~200 | ~500 |
| **Decorators** | ❌ | ✅ (adds complexity) |
| **Generator functions** | ✅ | ❌ |
| **Durability** | ✅ | ✅ |
| **Scheduling** | ✅ Built-in | ⚠️ Manual |
| **Learning curve** | Lower | Higher |
| **Boilerplate** | Minimal | Significant |

## Production Deployment

### Using Docker

```dockerfile
FROM node:18-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --production
COPY . .
RUN npm run build
CMD ["node", "dist/index.js"]
```

### Environment Variables

Set these in your production environment:
- `OPENAI_API_KEY`
- `DATABASE_URL` (e.g., Railway, Neon, or AWS RDS)
- `SLACK_WEBHOOK` (optional)
- `HN_KEYWORDS`

### Monitoring

The agent logs all activity to stdout. Pipe to your logging service:

```bash
npm start | tee -a agent.log
```

### Scaling

- **Vertical**: Increase `HN_KEYWORDS` to monitor more topics
- **Horizontal**: Run multiple instances with different keyword sets
- **Rate limiting**: Adjust `SCAN_INTERVAL_MS` to control API usage

## Troubleshooting

### Database connection fails

```bash
# Make sure PostgreSQL is running
pg_isready

# Create the database if it doesn't exist
createdb hackernews_agent

# Test connection
psql hackernews_agent -c "SELECT NOW();"
```

### OpenAI API errors

- Check your API key is valid
- Verify you have credits/quota
- Check rate limits if scanning many stories

### No interesting stories found

- Lower `RELEVANCE_THRESHOLD` (try 5 or 6)
- Adjust keywords to be more specific
- Try different time of day (HN content varies)

## Development

```bash
# Run in development mode (with auto-reload)
npm run dev

# Build
npm run build

# Clean build artifacts
npm run clean
```

## License

MIT

## Credits

Built with:
- [Resonate](https://www.resonatehq.io/) - Durable execution framework
- [OpenAI](https://openai.com/) - GPT-4 for content analysis
- [Hacker News Algolia API](https://hn.algolia.com/api) - Search interface
