import { MS_PER_YEAR } from '../math/time.ts';

/** What valuing a reward coin takes. */
export interface RewardCoin {
  decimals: number;
  priceUsd: number;
}

/** A program that pays a fixed budget evenly over a fixed time. */
export interface LinearProgram {
  startTimeMs: number;
  endTimeMs: number;
  /** Raw units of the reward coin, paid out evenly between start and end. */
  totalRewards: bigint;
}

/** Reward coins a program pays per year at `atMs`, raw units: even over its run, 0 outside it. */
export function linearRewardEmission(reward: LinearProgram, atMs: number): number {
  const durationMs = reward.endTimeMs - reward.startTimeMs;
  const running = reward.startTimeMs <= atMs && atMs < reward.endTimeMs;
  if (!running || durationMs <= 0 || reward.totalRewards === 0n) return 0;
  return (Number(reward.totalRewards) / durationMs) * MS_PER_YEAR;
}
