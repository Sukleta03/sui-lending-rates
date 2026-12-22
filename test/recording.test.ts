import { describe, expect, it } from 'vitest';
import type { SuiGrpcClient } from '../src/chain/client.ts';
import { recordingClient } from '../src/chain/recording.ts';

/** A stand-in for the node: objects by id, `0xmissing` answers with an error in place. */
function fakeClient() {
  const calls: string[] = [];
  const objectOf = (objectId: string) =>
    objectId === '0xmissing' ? new Error('not found') : { objectId, json: { id: objectId, value: '7' } };
  const client = {
    tag: 'node',
    async getObject(options: { objectId: string }) {
      calls.push(`getObject ${options.objectId}`);
      return { object: objectOf(options.objectId) };
    },
    async getObjects(options: { objectIds: string[] }) {
      calls.push(`getObjects ${options.objectIds.length}`);
      return { objects: options.objectIds.map(objectOf) };
    },
    whoAmI() {
      return this.tag;
    },
  };
  return { client: client as unknown as SuiGrpcClient, calls };
}

describe('recordingClient', () => {
  it('keeps the JSON of every object read, by object id, and returns what the node returned', async () => {
    const { client, calls } = fakeClient();
    const seen = new Map<string, unknown>();
    const recording = recordingClient(client, seen);

    const one = await recording.getObject({ objectId: '0xa' } as never);
    const many = await recording.getObjects({ objectIds: ['0xb', '0xmissing', '0xc'] } as never);

    expect((one as any).object.json).toEqual({ id: '0xa', value: '7' });
    expect((many as any).objects).toHaveLength(3);
    expect((many as any).objects[1]).toBeInstanceOf(Error);
    expect(calls).toEqual(['getObject 0xa', 'getObjects 3']);
    expect([...seen.keys()]).toEqual(['0xa', '0xb', '0xc']);
    expect(seen.get('0xc')).toEqual({ id: '0xc', value: '7' });
  });

  it('passes every other call through to the client unchanged', () => {
    const { client } = fakeClient();
    const recording = recordingClient(client, new Map()) as unknown as { whoAmI(): string };
    expect(recording.whoAmI()).toBe('node');
  });
});
