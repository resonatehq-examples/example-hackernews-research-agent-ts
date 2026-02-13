# Quick Start Guide

**Get running in 2 minutes.**

## Prerequisites

- Node.js 18+
- PostgreSQL
- OpenAI API key

## Installation

```bash
npm install
```

## Configuration

```bash
cp .env.example .env
# Edit .env with your settings
```

**Minimum required:**
```bash
export OPENAI_API_KEY="sk-your-key-here"
export DATABASE_URL="postgresql://localhost:5432/hackernews_agent"
```

## Database Setup

```bash
createdb hackernews_agent
```

## Run

### Single Scan (recommended for first try)

```bash
export HN_KEYWORDS="AI"
npm run once
```

### Continuous Monitoring

```bash
export HN_KEYWORDS="AI,Rust,TypeScript"
export SCAN_INTERVAL_MS=3600000  # 1 hour
npm start
```

## Example Output

```
🔍 Scanning HN for: "AI"
📚 Found 30 stories
📊 12 new stories to analyze

🎯 Found 2 interesting stories about "AI":

📰 GPT-5 Announced with Breakthrough Capabilities
   Relevance: 9/10
   OpenAI announces major improvements in reasoning and multimodal understanding...
   🔗 https://news.ycombinator.com/item?id=39847819
   📎 https://openai.com/blog/gpt-5

✅ Scan complete (4231ms)
```

## Common Issues

### Database Connection Failed

```bash
# Start PostgreSQL
brew services start postgresql  # macOS
sudo systemctl start postgresql  # Linux

# Create database
createdb hackernews_agent
```

### OpenAI API Error

```bash
# Verify key is set
echo $OPENAI_API_KEY

# Should output: sk-...
```

## What's Next?

- Read [README.md](README.md) for full documentation
- See [QUICK-TEST.md](QUICK-TEST.md) for testing instructions
- Check out more [Resonate examples](https://github.com/resonatehq-examples)

---

**Built with [Resonate](https://resonatehq.io)**
