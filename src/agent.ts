/**
 * Hacker News Research Agent using Resonate
 *
 * Monitors Hacker News for content matching your keywords. Uses AI to evaluate
 * relevance and runs continuously — surviving restarts without losing progress.
 *
 * Resonate checkpoints every step of each scan. If the process crashes mid-scan,
 * it resumes from the last successful checkpoint. The seenIds set is rebuilt
 * correctly on replay: Resonate re-runs the generator but returns cached results
 * for completed steps, so the set accumulates in the same order as before.
 *
 * No external database required.
 */

import type { Context } from '@resonatehq/sdk';
import OpenAI from 'openai';
import type { HNStory, StoryAnalysis, AgentConfig } from './types';

// ============================================================================
// Hacker News API
// ============================================================================

function* searchHackerNews(
  ctx: Context,
  keyword: string,
  maxResults: number = 30
): Generator {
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
// AI Analysis
// ============================================================================

function* analyzeStory(
  ctx: Context,
  openai: OpenAI,
  story: HNStory,
  keyword: string
): Generator {
  return yield* ctx.run(async () => {
    const prompt = `Analyze this Hacker News story for relevance to "${keyword}":

Title: ${story.title}
URL: ${story.url || 'No URL'}
Points: ${story.points}
Comments: ${story.num_comments}

Rate the relevance (1-10) and determine if it's interesting enough to notify someone.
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
      relevanceScore: analysis.relevanceScore || 5,
      summary: analysis.summary || '',
      keyPoints: analysis.keyPoints || [],
      isInteresting: analysis.isInteresting || false,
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
): Generator {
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
 * Fetches stories, skips any already in seenIds, analyzes the rest with AI,
 * and returns the IDs of newly processed stories so the caller can track them.
 *
 * Each step is a checkpoint — a crash mid-scan resumes from where it left off.
 */
export function* scanKeyword(
  ctx: Context,
  openai: OpenAI,
  config: AgentConfig,
  keyword: string,
  seenIds: Set<string>
): Generator {
  console.log(`🔍 Scanning HN for: "${keyword}"`);

  const stories = (yield* searchHackerNews(ctx, keyword)) as HNStory[];
  const newStories = stories.filter(s => !seenIds.has(s.objectID));

  console.log(`📚 ${stories.length} stories found, ${newStories.length} new`);

  const interesting: StoryAnalysis[] = [];
  const newlySeenIds: string[] = [];

  for (const story of newStories) {
    const analysis = (yield* analyzeStory(ctx, openai, story, keyword)) as StoryAnalysis;
    newlySeenIds.push(story.objectID);

    if (analysis.isInteresting && analysis.relevanceScore >= config.relevanceThreshold) {
      interesting.push(analysis);
    }
  }

  yield* notifyFindings(ctx, interesting, keyword, config.slackWebhook);

  console.log(`   Analyzed: ${newStories.length}  Interesting: ${interesting.length}\n`);

  return newlySeenIds;
}

/**
 * Continuous monitoring loop.
 *
 * Owns the seenIds set. On crash-recovery, Resonate replays the generator
 * and returns cached results for completed steps, so seenIds is rebuilt
 * correctly — no external state store needed.
 *
 * Sleeps durably between rounds: a restart during a sleep resumes the sleep
 * rather than triggering an immediate redundant scan.
 */
export function* monitorHackerNews(
  ctx: Context,
  openai: OpenAI,
  config: AgentConfig
): Generator {
  console.log('🤖 Hacker News Monitor Started');
  console.log(`📡 Keywords: ${config.keywords.join(', ')}`);
  console.log(`⏰ Scan interval: ${config.scanIntervalMs / 1000 / 60} minutes`);
  console.log(`🎯 Relevance threshold: ${config.relevanceThreshold}/10\n`);

  const seenIds = new Set<string>();

  while (true) {
    const scanStart = Date.now();

    for (const keyword of config.keywords) {
      try {
        const newlySeenIds = (yield* scanKeyword(ctx, openai, config, keyword, seenIds)) as string[];
        for (const id of newlySeenIds) seenIds.add(id);
      } catch (error) {
        console.error(`❌ Error scanning "${keyword}":`, error);
      }
    }

    const elapsed = Date.now() - scanStart;
    console.log(`✅ Round complete (${elapsed}ms)\n`);

    yield* ctx.sleep(config.scanIntervalMs);
  }
}
