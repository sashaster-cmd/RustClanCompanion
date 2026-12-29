import { createHttpClient, isDemo } from './client';
import { createDemoClient } from './demo';
import type { ApiClient } from './client';

export const client: ApiClient = isDemo ? createDemoClient() : createHttpClient();
export { isDemo };
