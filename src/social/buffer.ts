import type { Metric } from './types.ts';

/**
 * Posting to X through Buffer (developers.buffer.com): Buffer holds the X connection, so the
 * project needs no paid X API. A personal key from Buffer's Settings -> API; GraphQL at
 * api.buffer.com (every answer is HTTP 200: errors are in the body); images go to
 * uploads.buffer.com in one tus request. The free plan allows 600 requests a day.
 */

const API = 'https://api.buffer.com';
const UPLOADS = 'https://uploads.buffer.com/uploads';

export interface BufferPost {
  id: string;
  status: string;
  link: string | null;
  error: string | null;
  metrics: Metric[];
}

/** What the bot needs from Buffer; tests give a fake one. */
export interface BufferApi {
  /** The organization and X channel to post to (looked up when not configured). */
  target(): Promise<{ organizationId: string; channelId: string }>;
  uploadImage(organizationId: string, png: Uint8Array, name: string): Promise<string>;
  /** Posts now (or, where Buffer refuses that, at the queue's next time); returns the post's id. */
  createPost(channelId: string, text: string, assetId: string, altText: string): Promise<string>;
  post(id: string): Promise<BufferPost>;
}

export class BufferError extends Error {}

export function bufferApi(key: string, configured: { organizationId?: string | undefined; channelId?: string | undefined }): BufferApi {
  const auth = { authorization: `Bearer ${key}` };
  // Ids go into queries as string literals (JSON's quoting is GraphQL's), which spares naming
  // Buffer's id scalar types in variables.

  async function graphql<T>(query: string, variables: object = {}): Promise<T> {
    const response = await fetch(API, { method: 'POST', headers: { ...auth, 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(30_000) });
    if (response.status === 429) throw new BufferError(`Buffer: too many requests, retry after ${response.headers.get('retry-after') ?? '?'} s`);
    const json = (await response.json()) as { data?: T; errors?: Array<{ message: string; extensions?: { code?: string } }> };
    if (json.errors?.length) throw new BufferError(`Buffer: ${json.errors.map((error) => `${error.extensions?.code ?? ''} ${error.message}`.trim()).join('; ')}`);
    if (!json.data) throw new BufferError('Buffer: an answer with no data');
    return json.data;
  }

  let found: { organizationId: string; channelId: string } | null = null;

  async function create(channelId: string, text: string, assetId: string, altText: string, mode: 'shareNow' | 'addToQueue'): Promise<{ id?: string; error?: string }> {
    const data = await graphql<{ createPost: { post?: { id: string }; message?: string } }>(
      `mutation CreatePost($input: CreatePostInput!) { createPost(input: $input) { ... on PostActionSuccess { post { id } } ... on MutationError { message } } }`,
      { input: { channelId, schedulingType: 'automatic', mode, text, assets: [{ image: { id: assetId, metadata: { altText } } }] } },
    );
    return data.createPost.post ? { id: data.createPost.post.id } : { error: data.createPost.message ?? 'no post and no message' };
  }

  return {
    async target() {
      if (found) return found;
      let organizationId = configured.organizationId;
      if (!organizationId) {
        const data = await graphql<{ account: { organizations: Array<{ id: string }> } }>('query { account { organizations { id } } }');
        const organizations = data.account.organizations;
        if (organizations.length !== 1) throw new BufferError(`Buffer: ${organizations.length} organizations; set BUFFER_ORGANIZATION_ID`);
        organizationId = organizations[0]!.id;
      }
      let channelId = configured.channelId;
      if (!channelId) {
        const data = await graphql<{ channels: Array<{ id: string; service: string }> }>(
          `query { channels(input: { organizationId: ${JSON.stringify(organizationId)} }) { id service } }`,
        );
        const x = data.channels.filter((channel) => /twitter|^x$/i.test(channel.service));
        if (x.length !== 1) throw new BufferError(`Buffer: ${x.length} X channels; set BUFFER_CHANNEL_ID`);
        channelId = x[0]!.id;
      }
      found = { organizationId, channelId };
      return found;
    },

    async uploadImage(organizationId, png, name) {
      const b64 = (text: string) => Buffer.from(text).toString('base64');
      const response = await fetch(UPLOADS, {
        method: 'POST',
        headers: { ...auth, 'tus-resumable': '1.0.0', 'content-type': 'application/offset+octet-stream', 'upload-length': String(png.byteLength), 'upload-metadata': `filename ${b64(name)},organizationId ${b64(organizationId)}` },
        body: new Uint8Array(png),
        signal: AbortSignal.timeout(60_000),
      });
      if (response.status !== 201 && response.status !== 200) throw new BufferError(`Buffer upload: HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
      const asset = (await response.json()) as { id?: string; status?: string };
      if (!asset.id) throw new BufferError('Buffer upload: no asset id');
      if (asset.status && asset.status !== 'ready') throw new BufferError(`Buffer upload: asset is ${asset.status}`);
      return asset.id;
    },

    async createPost(channelId, text, assetId, altText) {
      const now = await create(channelId, text, assetId, altText, 'shareNow');
      if (now.id) return now.id;
      // Buffer may keep posting now to its own apps; the queue's next time is the fallback.
      const queued = await create(channelId, text, assetId, altText, 'addToQueue');
      if (queued.id) return queued.id;
      throw new BufferError(`Buffer refused the post: ${now.error}; queued: ${queued.error}`);
    },

    async post(id) {
      const data = await graphql<{ post: { id: string; status: string; externalLink: string | null; error: { message: string } | null; metrics: Array<{ type: string; value: number }> | null } }>(
        `query { post(input: { id: ${JSON.stringify(id)} }) { id status externalLink error { message } metrics { type value } } }`,
      );
      const post = data.post;
      return { id: post.id, status: post.status, link: post.externalLink, error: post.error?.message ?? null, metrics: (post.metrics ?? []).map((metric) => ({ type: metric.type, value: metric.value })) };
    },
  };
}
