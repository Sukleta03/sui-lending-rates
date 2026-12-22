import type { SuiGrpcClient } from './client.ts';

/** The node's latest epoch and checkpoint. */
export async function readChainTip(client: SuiGrpcClient): Promise<{ epoch: number; checkpoint: number }> {
  const { response } = await client.ledgerService.getServiceInfo({});
  const epoch = Number(response.epoch);
  const checkpoint = Number(response.checkpointHeight);
  if (!Number.isSafeInteger(epoch) || !Number.isSafeInteger(checkpoint)) {
    throw new Error('the node did not report its epoch and checkpoint');
  }
  return { epoch, checkpoint };
}
