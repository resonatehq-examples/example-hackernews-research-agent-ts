export interface HNStory {
  objectID: string;
  title: string;
  url?: string;
  points: number;
  num_comments: number;
  author: string;
  created_at: string;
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
  keyword: string;
  storiesFound: number;
  newlyAnalyzed: StoryAnalysis[];
}

export interface AgentConfig {
  keywords: string[];
  slackWebhook?: string;
  scanIntervalMs: number;
  relevanceThreshold: number;
}
