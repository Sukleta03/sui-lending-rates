import type { SuiGrpcClient } from '../chain/client.ts';
import type { TypeIndex } from '../chain/history.ts';
import type { CoinDecimals, ProtocolId, ProtocolRead } from '../model.ts';
import { CURRENT_MAIN_MARKET_LABEL } from './current/constants.ts';
import { readCurrent } from './current/reader.ts';
import { DEEPBOOK_MAIN_MARKET_LABEL } from './deepbook-margin/constants.ts';
import { readDeepbookMargin } from './deepbook-margin/reader.ts';
import { FLUID_MAIN_MARKET_LABEL } from './fluid/constants.ts';
import { readFluid } from './fluid/reader.ts';
import { NAVI_MAIN_MARKET_LABEL } from './navi/constants.ts';
import { readNavi } from './navi/reader.ts';
import { SCALLOP_MAIN_MARKET_LABEL } from './scallop/constants.ts';
import { readScallop } from './scallop/reader.ts';
import { SUILEND_MAIN_MARKET_LABEL } from './suilend/constants.ts';
import { readSuilend } from './suilend/reader.ts';

export type ProtocolReader = (
  client: SuiGrpcClient,
  nowMs: number,
  decimals: CoinDecimals,
  index: TypeIndex,
) => Promise<ProtocolRead>;

export interface Protocol {
  read: ProtocolReader;
  /**
   * The label of the market an ordinary depositor uses: the site shows its reserves under the
   * app itself, and other markets as apps of their own.
   */
  mainMarket: string;
}

/** Every supported protocol: how it is read and which of its markets is the main one. */
export const PROTOCOLS: Record<ProtocolId, Protocol> = {
  suilend: { read: readSuilend, mainMarket: SUILEND_MAIN_MARKET_LABEL },
  navi: { read: readNavi, mainMarket: NAVI_MAIN_MARKET_LABEL },
  scallop: { read: readScallop, mainMarket: SCALLOP_MAIN_MARKET_LABEL },
  current: { read: readCurrent, mainMarket: CURRENT_MAIN_MARKET_LABEL },
  fluid: { read: readFluid, mainMarket: FLUID_MAIN_MARKET_LABEL },
  'deepbook-margin': { read: readDeepbookMargin, mainMarket: DEEPBOOK_MAIN_MARKET_LABEL },
};
