#!/usr/bin/env node

import 'dotenv/config';
import { Resonate } from '@resonatehq/sdk';
import OpenAI from 'openai';
import { scanKeyword, monitorHackerNews } from './agent';
import type { AgentConfig } from './types';

function getConfig(): AgentConfig {
  return {
    keywords: process.env.HN_KEYWORDS?.split(',').map(k => k.trim()) || ['AI'],
    slackWebhook: process.env.SLACK_WEBHOOK,
    scanIntervalMs: Number(process.env.SCAN_INTERVAL_MS || 3600000),
    relevanceThreshold: Number(process.env.RELEVANCE_THRESHOLD || 7),
  };
}

async function main() {
  const openaiApiKey = process.env.OPENAI_API_KEY;
  if (!openaiApiKey) {
    console.error('❌ OPENAI_API_KEY environment variable required');
    process.exit(1);
  }

  const config = getConfig();
  const openai = new OpenAI({ apiKey: openaiApiKey });

  const resonate = new Resonate({ url: 'http://localhost:8001' });
  resonate.setDependency('openai', openai);
  resonate.setDependency('config', config);

  resonate.register(scanKeyword);
  resonate.register(monitorHackerNews);

  console.log('\n🤖 Hacker News Agent Worker Started');
  console.log(`⚙️  Keywords: ${config.keywords.join(', ')}`);
  console.log(`⏰ Scan interval: ${config.scanIntervalMs / 1000 / 60} minutes\n`);
  console.log('📝 Run a one-time scan for a keyword:');
  console.log('   resonate invoke scan-1 --func scanKeyword --arg "distributed systems"');
  console.log('\n📝 Start continuous monitoring of configured keywords:');
  console.log('   resonate invoke monitor-1 --func monitorHackerNews\n');

  const shutdown = () => {
    console.log('\n👋 Shutting down...');
    resonate.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(error => {
  console.error('❌ Fatal error:', error);
  process.exit(1);
});
