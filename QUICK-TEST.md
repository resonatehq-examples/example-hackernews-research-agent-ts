# Quick Test Guide

## 1. Start Resonate Server

```bash
resonate dev
```

Leave this running in one terminal.

## 2. Start the Worker

In another terminal:

```bash
npm run worker
```

You should see:
```
✅ Database connected
🤖 Hacker News Agent Worker Started
📡 Registered functions: initDatabase, scanKeyword, monitorHackerNews
```

Leave this running.

## 3. Invoke a Scan

In a third terminal:

```bash
# Scan for "resonate" keyword
resonate invoke scan-test-1 --func scanKeyword --arg "resonate"

# Scan for another keyword
resonate invoke scan-test-2 --func scanKeyword --arg "durable execution"

# Check status
resonate get scan-test-1
```

## 4. Start Continuous Monitoring

```bash
resonate invoke monitor-1 --func monitorHackerNews
```

This will run forever, scanning all configured keywords at the configured interval.

## Expected Output

The worker terminal will show:
- 🔍 Scanning HN for keywords
- 📚 Stories found
- 📊 Analysis results
- 📰 Interesting findings (if relevance score >= threshold)

## Troubleshooting

**Worker hangs on startup:**
- Make sure Resonate server is running (`resonate dev`)
- Check DATABASE_URL in .env

**No OpenAI analysis:**
- Check OPENAI_API_KEY in .env
- Verify API key is valid

**Database errors:**
- Run `createdb hackernews_agent`
- Check PostgreSQL is running
