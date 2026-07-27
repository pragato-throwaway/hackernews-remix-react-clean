import { debug } from 'debug';

import { FeedType } from '../models';
import { sampleData } from '../sample-data';

const logger = debug('app:DataSource');
logger.log = console.log.bind(console);

/*
  The upstream Hacker News data used to be read from the public HN Realtime
  Database. This module serves the exact same record shapes
  (https://github.com/HackerNews/API) from data that ships with the app, so the
  application is entirely self contained and has no third party dependency.
*/

/** A Job, Story, Comment, Poll or Poll Option as returned by the HN API */
export interface HnApiItem {
  id: number;
  type: string;
  by?: string;
  /** Creation time, unix seconds */
  time?: number;
  deleted?: boolean;
  dead?: boolean;
  /** Ids of the item's child comments, in ranked order */
  kids?: number[];
  parent?: number;
  text?: string;
  title?: string;
  url?: string;
  score?: number;
  /** Total comment count for stories/polls */
  descendants?: number;
}

/** A user profile as returned by the HN API */
export interface HnApiUser {
  id: string;
  /** Account creation time, unix seconds */
  created: number;
  karma: number;
  about?: string;
  /** Ids of the items the user submitted */
  submitted?: number[];
  deleted?: boolean;
  dead?: boolean;
}

const toSeconds = (milliseconds: number): number => Math.floor(milliseconds / 1000);

function storyToApiItem(story: typeof sampleData.newsItems[number]): HnApiItem {
  return {
    id: story.id,
    type: story.type || 'story',
    by: story.submitterId,
    time: toSeconds(story.creationTime),
    kids: [...(story.comments ?? [])],
    text: story.text ?? undefined,
    title: story.title,
    url: story.url,
    score: story.upvoteCount,
    descendants: story.commentCount,
  };
}

function commentToApiItem(comment: typeof sampleData.comments[number]): HnApiItem {
  return {
    id: comment.id,
    type: comment.type || 'comment',
    by: comment.submitterId,
    time: toSeconds(comment.creationTime),
    kids: [...(comment.comments ?? [])],
    parent: comment.parent,
    text: comment.text,
  };
}

function userToApiUser(user: typeof sampleData.users[number]): HnApiUser {
  return {
    id: user.id,
    created: toSeconds(user.creationTime),
    karma: user.karma,
    about: user.about,
    submitted: [...(user.posts ?? [])],
  };
}

const isAsk = (item: HnApiItem): boolean => /^ask hn[:?]/i.test(item.title ?? '');
const isShow = (item: HnApiItem): boolean => /^(show|launch) hn[:?]/i.test(item.title ?? '');
const isJob = (item: HnApiItem): boolean =>
  item.type === 'job' || /\bis hiring\b|\bhiring\b/i.test(item.title ?? '');

/**
 * The upstream HN feed endpoints return up to 500 story ids each, which is what
 * makes the paginated feeds deep enough to browse. The bundled seed data only
 * holds a single page, so it is expanded deterministically into a full ranking
 * of derived stories, all of which are fetchable by id like any other item.
 */
const FEED_DEPTH = 500;

/** Ids for the derived stories, kept well clear of the seed and runtime ids */
const DERIVED_ID_BASE = 1_000_000;

const ONE_MINUTE_IN_SECONDS = 60;

function buildDerivedStories(seeds: HnApiItem[]): HnApiItem[] {
  if (!seeds.length) {
    return [];
  }

  const newestSeedTime = Math.max(...seeds.map((seed) => seed.time ?? 0));

  return Array.from({ length: FEED_DEPTH }, (_unused, index) => {
    const seed = seeds[index % seeds.length];
    const generation = Math.floor(index / seeds.length) + 1;

    return {
      ...seed,
      id: DERIVED_ID_BASE + index,
      kids: [],
      descendants: 0,
      // Rank monotonically below the seed page, oldest last
      score: Math.max(1, Math.round((seed.score ?? 1) / (generation + 1))),
      time: newestSeedTime - (index + 1) * ONE_MINUTE_IN_SECONDS * generation,
    };
  });
}

/**
 * Read only, in-memory source of the upstream Hacker News data.
 */
export class HnDataSource {
  private readonly items = new Map<number, HnApiItem>();

  private readonly users = new Map<string, HnApiUser>();

  private readonly feeds = new Map<FeedType, number[]>();

  constructor() {
    [...sampleData.newsItems, ...sampleData.topStoriesCache, ...sampleData.newStoriesCache].forEach(
      (story) => {
        if (!this.items.has(story.id)) {
          this.items.set(story.id, storyToApiItem(story));
        }
      }
    );

    sampleData.comments.forEach((comment) => {
      if (!this.items.has(comment.id)) {
        this.items.set(comment.id, commentToApiItem(comment));
      }
    });

    sampleData.users.forEach((user) => this.users.set(user.id, userToApiUser(user)));

    // Deepen the feeds so they paginate like the upstream API did
    const seedStories = [...this.items.values()].filter((item) => item.type !== 'comment');
    buildDerivedStories(seedStories).forEach((story) => this.items.set(story.id, story));

    this.buildFeeds();

    logger(
      'Initialised in-memory Hacker News data source with items/users:',
      this.items.size,
      this.users.size
    );
  }

  /** Ranks the stories into the six feeds the app renders */
  private buildFeeds(): void {
    const stories = [...this.items.values()].filter((item) => item.type !== 'comment');
    const knownStory = (id: number): boolean => this.items.has(id);

    const byScore = [...stories]
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .map(({ id }) => id);
    const byNewest = [...stories].sort((a, b) => (b.time ?? 0) - (a.time ?? 0)).map(({ id }) => id);

    /** Puts the hand curated ranking first, then everything else, without duplicates */
    const curatedFirst = (curated: number[], rest: number[]): number[] => [
      ...new Set([...curated.filter(knownStory), ...rest]),
    ];

    this.feeds.set(FeedType.TOP, curatedFirst(sampleData.top, byScore));
    this.feeds.set(FeedType.NEW, curatedFirst(sampleData.new, byNewest));
    this.feeds.set(FeedType.BEST, byScore);
    this.feeds.set(
      FeedType.ASK,
      stories.filter(isAsk).map(({ id }) => id)
    );
    this.feeds.set(
      FeedType.SHOW,
      stories.filter(isShow).map(({ id }) => id)
    );
    this.feeds.set(
      FeedType.JOB,
      stories.filter(isJob).map(({ id }) => id)
    );
  }

  /** Equivalent of the HN API `/item/<id>.json` endpoint */
  async getItem(id: number): Promise<HnApiItem | null> {
    return this.items.get(id) ?? null;
  }

  /** Equivalent of the HN API `/user/<id>.json` endpoint */
  async getUser(id: string): Promise<HnApiUser | null> {
    return this.users.get(id) ?? null;
  }

  /** Equivalent of the HN API `/<type>stories.json` endpoints */
  async getFeed(feedType: FeedType): Promise<number[] | null> {
    return this.feeds.get(feedType) ?? null;
  }
}
