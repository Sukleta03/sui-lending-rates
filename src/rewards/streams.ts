import type { ProtocolId, RewardStream } from '../model.ts';

/** Sum of the reward APRs that could be computed. */
export function sumAprs(streams: RewardStream[]): number {
  return streams.reduce((sum, stream) => sum + (stream.apr ?? 0), 0);
}

/**
 * The key of a reward line (`RewardStream.line`). It starts with the protocol's id, which is how
 * counting tells whose history a line needs, and it is stored with the line's shares: changing
 * the parts of a key starts its line anew.
 */
export function rewardLine(protocol: ProtocolId, ...parts: Array<string | number>): string {
  return [protocol, ...parts].join('|');
}
