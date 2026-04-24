/**
 * Hacker News Research Agent using Resonate
 *
 * Monitors Hacker News for content matching your keywords. Uses an LLM to
 * rank relevance and runs continuously — surviving restarts without losing
 * progress.
 *
 * Every step is a durable checkpoint. On crash, Resonate re-runs the generator
 * but returns cached results for completed steps, so accumulated state rebuilds
 * in the same order. The promise store IS the state store — no external DB.
 */

import type { Context } from '@resonatehq/sdk';
import OpenAI from 'openai';
import type { HNStory, StoryAnalysis, ScanResult, AgentConfig } from './types';

// ============================================================================
// Hacker News API
// ============================================================================

function* searchHackerNews(
  ctx: Context,
  keyword: string,
  maxResults: number = 30
): Generator<any, HNStory[], any> {
  return yield* ctx.run(async () => {
    const url = `https://hn.algolia.com/api/v1/search?${new URLSearchParams({
      query: keyword,
      hitsPerPage: maxResults.toString(),
      tags: 'story',
    })}`;

    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`HN API error: ${response.status}`);

    const data: any = await response.json();
    return (data.hits || []) as HNStory[];
  });
}

// ============================================================================
// LLM Analysis
// ============================================================================

function* analyzeStory(
  ctx: Context,
  story: HNStory,
  keyword: string
): Generator<any, StoryAnalysis, any> {
  return yield* ctx.run(async () => {
    const openai = ctx.getDependency<OpenAI>('openai')!;

    const prompt = `Analyze this Hacker News story for relevance to "${keyword}":

Title: ${story.title}
URL: ${story.url || 'No URL'}
Points: ${story.points}
Comments: ${story.num_comments}

Rate the relevance (1-10) and decide if it is interesting enough to notify someone.
A story is interesting if it:
- Provides actionable insights or news
- Discusses significant developments or trends
- Contains technical depth or novel approaches
- Has strong community engagement (high points/comments)

Respond with JSON:
{
  "relevanceScore": <1-10>,
  "summary": "<2-3 sentence summary>",
  "keyPoints": ["<point 1>", "<point 2>", ...],
  "isInteresting": <true/false>
}`;

    const response = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are a research analyst. Analyze content and provide structured assessments in JSON format.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.1,
      max_tokens: 500,
      response_format: { type: 'json_object' },
    });

    const content = response.choices[0]?.message?.content || '{}';
    const analysis = JSON.parse(content);

    return {
      storyId: story.objectID,
      title: story.title,
      url: story.url || '',
      hnUrl: `https://news.ycombinator.com/item?id=${story.objectID}`,
      relevanceScore: analysis.relevanceScore ?? 5,
      summary: analysis.summary || '',
      keyPoints: analysis.keyPoints || [],
      isInteresting: analysis.isInteresting ?? false,
    } as StoryAnalysis;
  });
}

// ============================================================================
// Notifications
// ============================================================================

function* notifyFindings(
  ctx: Context,
  findings: StoryAnalysis[],
  keyword: string,
  slackWebhook?: string
): Generator<any, void, any> {
  yield* ctx.run(async () => {
    if (findings.length === 0) {
      console.log(`📭 No interesting findings for "${keyword}"`);
      return;
    }

    const count = findings.length;
    const word = count === 1 ? 'story' : 'stories';
    console.log(`\n🎯 Found ${count} interesting ${word} about "${keyword}":\n`);

    for (const f of findings) {
      console.log(`  📰 ${f.title}`);
      console.log(`     Relevance: ${f.relevanceScore}/10`);
      console.log(`     ${f.summary}`);
      console.log(`     🔗 ${f.hnUrl}`);
      if (f.url) console.log(`     📎 ${f.url}`);
      console.log('');
    }

    if (slackWebhook) {
      const message = {
        text: `🔍 Found ${count} interesting HN ${word} about *${keyword}*`,
        blocks: findings.map(f => ({
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*<${f.hnUrl}|${f.title}>* (${f.relevanceScore}/10)\n${f.summary}${f.url ? `\n📎 <${f.url}|Original Article>` : ''}`,
          },
        })),
      };

      await fetch(slackWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message),
      });

      console.log('✅ Notified via Slack');
    }
  });
}

// ============================================================================
// Durable Workflows
// ============================================================================

/**
 * One durable scan for a single keyword.
 *
 * Fetches stories, analyzes any not already in `seenIds` with the LLM, and
 * returns the full analysis set. `seenIds` is a plain string array so this
 * function is RPC-invokable — callers without prior state pass `[]` (or omit
 * the arg via the CLI).
 *
 * Each internal `yield* ctx.run()` is a checkpoint: a crash mid-scan resumes
 * from the last completed step.
 */
export function* scanKeyword(
  ctx: Context,
  keyword: string,
  seenIds: string[] = []
): Generator<any, ScanResult, any> {
  const config = ctx.getDependency<AgentConfig>('config')!;

  const stories = yield* searchHackerNews(ctx, keyword);
  const seen = new Set(seenIds);
  const newStories = stories.filter(s => !seen.has(s.objectID));

  const newlyAnalyzed: StoryAnalysis[] = [];
  for (const story of newStories) {
    const analysis = yield* analyzeStory(ctx, story, keyword);
    newlyAnalyzed.push(analysis);
  }

  const interesting = newlyAnalyzed.filter(
    a => a.isInteresting && a.relevanceScore >= config.relevanceThreshold
  );

  yield* notifyFindings(ctx, interesting, keyword, config.slackWebhook);

  return {
    keyword,
    storiesFound: stories.length,
    newlyAnalyzed,
  };
}

/**
 * Continuous monitoring loop.
 *
 * Owns the `seenIds` set. On crash-recovery Resonate replays this generator
 * and returns cached results for completed `scanKeyword` calls, so `seenIds`
 * rebuilds deterministically — the promise store IS the state store.
 *
 * `yield* ctx.sleep(...)` between rounds is a durable timer: a restart during
 * sleep resumes the sleep rather than triggering an immediate redundant scan.
 */
export function* monitorHackerNews(
  ctx: Context
): Generator<any, void, any> {
  const config = ctx.getDependency<AgentConfig>('config')!;

  console.log('🤖 Hacker News Monitor Started');
  console.log(`📡 Keywords: ${config.keywords.join(', ')}`);
  console.log(`⏰ Scan interval: ${config.scanIntervalMs / 1000 / 60} minutes`);
  console.log(`🎯 Relevance threshold: ${config.relevanceThreshold}/10\n`);

  const seenIds = new Set<string>();

  while (true) {
    for (const keyword of config.keywords) {
      try {
        const result = yield* scanKeyword(ctx, keyword, Array.from(seenIds));
        for (const a of result.newlyAnalyzed) seenIds.add(a.storyId);
      } catch (error) {
        console.error(`❌ Error scanning "${keyword}":`, error);
      }
    }

    yield* ctx.sleep(config.scanIntervalMs);
  }
}
