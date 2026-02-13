/**
 * Hacker News Research Agent using Resonate
 * 
 * This agent monitors Hacker News for interesting content based on keywords,
 * uses AI to analyze relevance, and notifies when interesting content is found.
 * 
 * Key features:
 * - Durable execution (survives restarts)
 * - Deduplication (doesn't re-process same stories)
 * - Scheduled scanning (configurable interval)
 * - AI-powered relevance analysis
 */

import type { Context } from '@resonatehq/sdk';
import { Pool } from 'pg';
import OpenAI from 'openai';
import type { HNStory, StoryAnalysis, ScanResult, AgentConfig } from './types';

// ============================================================================
// Database Operations
// ============================================================================

export function* initDatabase(ctx: Context, pool: Pool): Generator {
  yield ctx.run(async () => {
    const client = await pool.connect();
    
    try {
      // Create table for tracking processed stories
      await client.query(`
        CREATE TABLE IF NOT EXISTS processed_stories (
          story_id VARCHAR(255) PRIMARY KEY,
          title TEXT NOT NULL,
          url TEXT,
          processed_at TIMESTAMP DEFAULT NOW(),
          relevance_score INTEGER,
          was_interesting BOOLEAN
        )
      `);
      
      // Create index for faster lookups
      await client.query(`
        CREATE INDEX IF NOT EXISTS idx_processed_at 
        ON processed_stories(processed_at DESC)
      `);
    } finally {
      client.release();
    }
  });
}

function* hasProcessedStory(
  ctx: Context, 
  pool: Pool, 
  storyId: string
): Generator {
  return yield ctx.run(async () => {
    const result = await pool.query(
      'SELECT 1 FROM processed_stories WHERE story_id = $1',
      [storyId]
    );
    return result.rows.length > 0;
  });
}

function* markStoryProcessed(
  ctx: Context,
  pool: Pool,
  analysis: StoryAnalysis
): Generator {
  yield ctx.run(async () => {
    await pool.query(
      `INSERT INTO processed_stories 
       (story_id, title, url, relevance_score, was_interesting)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (story_id) DO NOTHING`,
      [
        analysis.storyId,
        analysis.title,
        analysis.url,
        analysis.relevanceScore,
        analysis.isInteresting
      ]
    );
  });
}

// ============================================================================
// Hacker News API
// ============================================================================

function* searchHackerNews(
  ctx: Context,
  keyword: string,
  maxResults: number = 30
): Generator {
  return yield ctx.run(async () => {
    const url = `https://hn.algolia.com/api/v1/search?${new URLSearchParams({
      query: keyword,
      hitsPerPage: maxResults.toString(),
      tags: 'story'
    })}`;
    
    const response = await fetch(url, {
      signal: AbortSignal.timeout(30000)
    });
    
    if (!response.ok) {
      throw new Error(`HN API error: ${response.status}`);
    }
    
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
  return yield ctx.run(async () => {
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
          content: 'You are a research analyst. Analyze content and provide structured assessments in JSON format.'
        },
        {
          role: 'user',
          content: prompt
        }
      ],
      temperature: 0.1,
      max_tokens: 500,
      response_format: { type: 'json_object' }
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
      isInteresting: analysis.isInteresting || false
    } as StoryAnalysis;
  });
}

// ============================================================================
// Notification
// ============================================================================

function* notifyFindings(
  ctx: Context,
  findings: StoryAnalysis[],
  keyword: string,
  slackWebhook?: string
): Generator {
  yield ctx.run(async () => {
    if (findings.length === 0) {
      console.log(`📭 No interesting findings for "${keyword}"`);
      return;
    }
    
    console.log(`\n🎯 Found ${findings.length} interesting ${findings.length === 1 ? 'story' : 'stories'} about "${keyword}":\n`);
    
    for (const finding of findings) {
      console.log(`📰 ${finding.title}`);
      console.log(`   Relevance: ${finding.relevanceScore}/10`);
      console.log(`   ${finding.summary}`);
      console.log(`   🔗 ${finding.hnUrl}`);
      if (finding.url) {
        console.log(`   📎 ${finding.url}`);
      }
      console.log('');
    }
    
    // Send to Slack if webhook is configured
    if (slackWebhook) {
      const message = {
        text: `🔍 Found ${findings.length} interesting HN ${findings.length === 1 ? 'story' : 'stories'} about *${keyword}*`,
        blocks: findings.map(f => ({
          type: 'section',
          text: {
            type: 'mrkdwn',
            text: `*<${f.hnUrl}|${f.title}>* (${f.relevanceScore}/10)\n${f.summary}\n${f.url ? `📎 <${f.url}|Original Article>` : ''}`
          }
        }))
      };
      
      await fetch(slackWebhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(message)
      });
      
      console.log('✅ Notified via Slack');
    }
  });
}

// ============================================================================
// Main Agent Workflow
// ============================================================================

/**
 * Single scan of Hacker News for a keyword
 * This is the core durable workflow
 */
export function* scanKeyword(
  ctx: Context,
  pool: Pool,
  openai: OpenAI,
  config: AgentConfig,
  keyword: string
): Generator {
  console.log(`🔍 Scanning HN for: "${keyword}"`);
  
  // Search Hacker News
  const stories = (yield* searchHackerNews(ctx, keyword)) as HNStory[];
  console.log(`📚 Found ${stories.length} stories`);
  
  // Filter out already-processed stories
  const newStories: HNStory[] = [];
  for (const story of stories) {
    const processed = (yield* hasProcessedStory(ctx, pool, story.objectID)) as boolean;
    if (!processed) {
      newStories.push(story);
    }
  }
  
  console.log(`📊 ${newStories.length} new stories to analyze`);
  
  // Analyze each new story
  const interestingFindings: StoryAnalysis[] = [];
  
  for (const story of newStories) {
    const analysis = (yield* analyzeStory(ctx, openai, story, keyword)) as StoryAnalysis;
    
    // Mark as processed
    yield* markStoryProcessed(ctx, pool, analysis);
    
    // Collect interesting findings
    if (analysis.isInteresting && analysis.relevanceScore >= config.relevanceThreshold) {
      interestingFindings.push(analysis);
    }
  }
  
  // Notify if we found anything interesting
  if (interestingFindings.length > 0) {
    yield* notifyFindings(ctx, interestingFindings, keyword, config.slackWebhook);
  }
  
  // Log summary
  console.log(`\n📊 Scan Results for "${keyword}":`);
  console.log(`   Stories found: ${stories.length}`);
  console.log(`   New stories analyzed: ${newStories.length}`);
  console.log(`   Interesting findings: ${interestingFindings.length}\n`);
}

/**
 * Scheduled monitoring workflow
 * Runs continuously, scanning at configured intervals
 */
export function* monitorHackerNews(
  ctx: Context,
  pool: Pool,
  openai: OpenAI,
  config: AgentConfig
): Generator {
  // Initialize database
  yield* initDatabase(ctx, pool);
  
  console.log('🤖 Hacker News Monitor Started');
  console.log(`📡 Monitoring keywords: ${config.keywords.join(', ')}`);
  console.log(`⏰ Scan interval: ${config.scanIntervalMs / 1000 / 60} minutes`);
  console.log(`🎯 Relevance threshold: ${config.relevanceThreshold}/10\n`);
  
  // Main monitoring loop
  while (true) {
    const scanStart = Date.now();
    
    // Scan each keyword
    for (const keyword of config.keywords) {
      try {
        yield* scanKeyword(ctx, pool, openai, config, keyword);
      } catch (error) {
        console.error(`❌ Error scanning "${keyword}":`, error);
        // Continue with other keywords even if one fails
      }
    }
    
    const scanDuration = Date.now() - scanStart;
    console.log(`✅ Scan complete (${scanDuration}ms)\n`);
    
    // Sleep until next scan
    yield ctx.sleep(config.scanIntervalMs);
  }
}
