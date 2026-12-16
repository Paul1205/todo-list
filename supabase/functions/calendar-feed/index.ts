import { handleFeed } from './handler.ts';

Deno.serve((request) => handleFeed(request));
