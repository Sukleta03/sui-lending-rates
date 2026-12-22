import type { SiteLicense } from './types.ts';

/** The licence of our own figures (rates, loops, history): CC BY 4.0. */
const DATA_LICENSE_NAME = 'CC BY 4.0';
const DATA_LICENSE_URL = 'https://creativecommons.org/licenses/by/4.0/';

/**
 * The licence written at the top of rates.json and history.json. The credit names the site's
 * address when the writer knows it (SITE_URL, as for the site's build), else the name alone.
 */
export function dataLicense(siteUrl: string | undefined = process.env.SITE_URL): SiteLicense {
  const address = siteUrl?.trim().replace(/\/+$/, '') ?? '';
  return {
    name: DATA_LICENSE_NAME,
    url: DATA_LICENSE_URL,
    attribution: address === '' ? 'Sui APR Compass' : `Sui APR Compass (${address})`,
    source: 'Read from the Sui blockchain',
  };
}
