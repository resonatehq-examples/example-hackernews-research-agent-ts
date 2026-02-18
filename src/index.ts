#!/usr/bin/env node

import 'dotenv/config';
import { Resonate, type Context } from '@resonatehq/sdk';
import OpenAI from 'openai';
import { scanKeyword, monitorHackerNews } from './agent';
import type { AgentConfig } from './types';

// ============================================================================
// Configuration
// ============================================================================

function getConfig(): AgentConfig {
  const openaiApiKey = process.env.OPENAI_API_KEY;
  if (!openaiApiKey) {
    console.error('❌ OPENAI_API_KEY environment variable required');
    process.exit(1);
  }

  return {
    keywords: process.env.HN_KEYWORDS?.split(',').map(k => k.trim()) || ['AI'],
    openaiApiKey,
    slackWebhook: process.env.SLACK_WEBHOOK,
    scanIntervalMs: parseInt(process.env.SCAN_INTERVAL_MS || '3600000'),
    relevanceThreshold: parseInt(process.env.RELEVANCE_THRESHOLD || '7'),
  };
}

// ============================================================================
// Main
// ============================================================================

async function main() {
  const config = getConfig();
  const openai = new OpenAI({ apiKey: config.openaiApiKey });

  const resonate = new Resonate({ url: 'http://localhost:8001' });

  resonate.register('scanKeyword', function* (ctx: Context, keyword: string, seenIds: Set<string>) {
    return yield* scanKeyword(ctx, openai, config, keyword, seenIds);
  });

  resonate.register('monitorHackerNews', function* (ctx: Context) {
    return yield* monitorHackerNews(ctx, openai, config);
  });

  console.log('\n🤖 Hacker News Agent Worker Started');
  console.log(`⚙️  Keywords: ${config.keywords.join(', ')}`);
  console.log(`⏰ Scan interval: ${config.scanIntervalMs / 1000 / 60} minutes\n`);
  console.log('📝 To run a one-time scan:');
  console.log('   resonate invoke scan-1 --func scanKeyword --arg "distributed systems"');
  console.log('\n📝 To start continuous monitoring:');
  console.log('   resonate invoke monitor-1 --func monitorHackerNews\n');

  process.on('SIGINT', () => {
    console.log('\n👋 Shutting down...');
    resonate.stop();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    console.log('\n👋 Shutting down...');
    resonate.stop();
    process.exit(0);
  });
}

main().catch(error => {
  console.error('❌ Fatal error:', error);
  process.exit(1);
});
