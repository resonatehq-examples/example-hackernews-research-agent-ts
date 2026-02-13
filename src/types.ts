/**
 * Type definitions for Hacker News Research Agent
 */

export interface HNStory {
  objectID: string;
  title: string;
  url?: string;
  points: number;
  num_comments: number;
  author: string;
  created_at: string;
}

export interface HNComment {
  objectID: string;
  comment_text: string;
  author: string;
  created_at: string;
  story_id: string;
}

export interface SearchResult {
  hits: HNStory[] | HNComment[];
}

export interface StoryAnalysis {
  storyId: string;
  title: string;
  url: string;
  hnUrl: string;
  relevanceScore: number;
  summary: string;
  keyPoints: string[];
  isInteresting: boolean;
}

export interface ScanResult {
  timestamp: Date;
  keyword: string;
  storiesFound: number;
  newStoriesAnalyzed: number;
  interestingFindings: StoryAnalysis[];
}

export interface AgentConfig {
  keywords: string[];
  openaiApiKey: string;
  slackWebhook?: string;
  scanIntervalMs: number; // How often to scan (default: 1 hour)
  relevanceThreshold: number; // Minimum score to notify (default: 7)
}
