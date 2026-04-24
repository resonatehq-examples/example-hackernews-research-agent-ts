#!/usr/bin/env node

/**
 * Hacker News Research Agent - Worker
 * 
 * This is the worker process that registers durable functions with Resonate.
 * To run scans, invoke via CLI:
 * 
 *   resonate invoke scan-1 --func scanKeyword --arg "resonate"
 *   resonate invoke monitor-1 --func monitorHackerNews
 */

import 'dotenv/config';
import { Resonate, type Context } from '@resonatehq/sdk';
import { Pool } from 'pg';
import OpenAI from 'openai';
import { initDatabase, scanKeyword, monitorHackerNews } from './agent';
import type { AgentConfig } from './types';

// ============================================================================
// Configuration
// ============================================================================

function getConfig(): AgentConfig {
  const keywords = process.env.HN_KEYWORDS?.split(',').map(k => k.trim()) || ['AI'];
  const openaiApiKey = process.env.OPENAI_API_KEY;
  
  if (!openaiApiKey) {
    console.error('❌ OPENAI_API_KEY environment variable required');
    process.exit(1);
  }
  
  return {
    keywords,
    openaiApiKey,
    slackWebhook: process.env.SLACK_WEBHOOK,
    scanIntervalMs: parseInt(process.env.SCAN_INTERVAL_MS || '3600000'), // 1 hour default
    relevanceThreshold: parseInt(process.env.RELEVANCE_THRESHOLD || '7')
  };
}

// ============================================================================
// Main
// ============================================================================

async function main() {
  const config = getConfig();
  
  // Initialize Resonate (connect to server)
  const resonate = new Resonate({
    url: process.env.RESONATE_URL || 'http://localhost:8001'
  });
  
  // Initialize PostgreSQL
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/hackernews_agent',
    max: 10
  });
  
  // Test database connection
  try {
    await pool.query('SELECT NOW()');
    console.log('✅ Database connected');
  } catch (error) {
    console.error('❌ Database connection failed:', error);
    console.error('\nMake sure PostgreSQL is running and DATABASE_URL is set correctly.');
    process.exit(1);
  }
  
  // Initialize OpenAI
  const openai = new OpenAI({
    apiKey: config.openaiApiKey
  });
  
  // Register durable functions
  resonate.register(
    'initDatabase',
    function* (ctx: Context) { return yield* initDatabase(ctx, pool); }
  );

  resonate.register(
    'scanKeyword',
    function* (ctx: Context, keyword: string) { return yield* scanKeyword(ctx, pool, openai, config, keyword); }
  );

  resonate.register(
    'monitorHackerNews',
    function* (ctx: Context) { return yield* monitorHackerNews(ctx, pool, openai, config); }
  );
  
  console.log('\n🤖 Hacker News Agent Worker Started');
  console.log(`📡 Registered functions: initDatabase, scanKeyword, monitorHackerNews`);
  console.log(`⚙️  Keywords: ${config.keywords.join(', ')}`);
  console.log(`⏰ Scan interval: ${config.scanIntervalMs / 1000 / 60} minutes\n`);
  console.log('📝 To run a scan:');
  console.log('   resonate invoke scan-1 --func scanKeyword --arg "resonate"');
  console.log('\n📝 To start monitoring:');
  console.log('   resonate invoke monitor-1 --func monitorHackerNews\n');
  
  // Gracefully stop on shutdown
  process.on('SIGINT', () => {
    console.log('\n👋 Shutting down...');
    resonate.stop();
    pool.end();
    process.exit(0);
  });
  
  process.on('SIGTERM', () => {
    console.log('\n👋 Shutting down...');
    resonate.stop();
    pool.end();
    process.exit(0);
  });
}

main().catch((error) => {
  console.error('❌ Fatal error:', error);
  process.exit(1);
});
