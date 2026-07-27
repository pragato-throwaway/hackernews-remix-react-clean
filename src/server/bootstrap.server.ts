import { dev } from './config.server';
import { HnCache } from './database/cache';
import { watchFeeds } from './database/feed-updater';
import { HnDatabase } from './database/database';
import { HnDataSource } from './database/hn-data-source';
import { CommentService } from './services/comment-service.server';
import { FeedService } from './services/feed-service.server';
import { ItemService } from './services/item-service.server';
import { StoryService } from './services/story-service.server';
import { UserService } from './services/user-service.server';

const FIVE_SECONDS = 1000 * 5;

// Seed the in-memory data from the bundled Hacker News data source
const delay = dev ? FIVE_SECONDS : 0;

const cache = new HnCache();
const db = new HnDatabase(new HnDataSource(), cache);
watchFeeds(db, cache, delay);

export const commentService = new CommentService(db, cache);
export const feedService = new FeedService(db, cache);
export const itemService = new ItemService(db, cache);
export const newsItemService = new StoryService(db, cache);
export const userService = new UserService(db, cache);
