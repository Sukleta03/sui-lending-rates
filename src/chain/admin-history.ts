import { graphqlQuery, paginate, type GraphqlQuery } from './graphql.ts';
import { asArray, asObject, asSafeInt, asString } from './json.ts';

/** A transaction as the admin readers need it: when, whether it went through, who signed and what it called. */
export interface ChainTransaction {
  digest: string;
  atMs: number;
  ok: boolean;
  /** The first signature, base64, scheme flag first: tells a single key from a multisig. */
  signature: string | null;
  /** The transaction's JSON (`transactionJson`): inputs and commands. */
  json: unknown;
}

/** Reads of who runs a protocol and what its admins did, for the apps' profiles. */
export interface AdminHistory {
  holdersOfType(type: string): Promise<Array<{ address: string; type: string; json: unknown; owner: string | null }>>;
  transactionsTouching(objectId: string, count: number): Promise<ChainTransaction[]>;
  transactionsSentBy(address: string, sinceMs: number, maxCount: number): Promise<ChainTransaction[]>;
  latestPackage(originalId: string): Promise<{ address: string; version: number; published: ChainTransaction }>;
  fieldValues(parentId: string): Promise<Array<{ name: unknown; value: unknown }>>;
  typeOf(objectId: string): Promise<{ type: string; json: unknown }>;
}

function transactionOf(node: unknown, path: string): ChainTransaction {
  const tx = asObject(node, path);
  const effects = asObject(tx.effects, `${path}.effects`);
  const atMs = Date.parse(asString(effects.timestamp, `${path}.effects.timestamp`));
  if (!Number.isFinite(atMs)) throw new Error(`${path}: unreadable time`);
  const [first] = Array.isArray(tx.signatures) ? tx.signatures : [];
  const signature = (first as { signatureBytes?: unknown } | undefined)?.signatureBytes;
  return {
    digest: asString(tx.digest, `${path}.digest`),
    atMs,
    ok: effects.status === 'SUCCESS',
    signature: typeof signature === 'string' ? signature : null,
    json: tx.transactionJson,
  };
}

/** `AdminHistory` over Mysten's GraphQL service. */
export class GraphqlAdminHistory implements AdminHistory {
  readonly #query: GraphqlQuery;

  constructor(...service: Parameters<typeof graphqlQuery>) {
    this.#query = graphqlQuery(...service);
  }

  /** An object's current Move type and JSON. */
  async typeOf(objectId: string): Promise<{ type: string; json: unknown }> {
    const data = await this.#query('query($id: SuiAddress!) { object(address: $id) { asMoveObject { contents { json type { repr } } } } }', { id: objectId });
    const path = `object ${objectId}`;
    const contents = asObject(asObject(asObject(data.object, path).asMoveObject, `${path}.asMoveObject`).contents, `${path}.contents`);
    return { type: asString(asObject(contents.type, `${path}.type`).repr, `${path}.type.repr`), json: contents.json };
  }

  /**
   * Holders of every live object of a Move type: the address that owns each, or `null` when an
   * object or nobody owns it (shared, wrapped, immutable).
   */
  async holdersOfType(type: string): Promise<Array<{ address: string; type: string; json: unknown; owner: string | null }>> {
    return paginate(this.#query, {
      text: 'query($type: String!, $after: String) { objects(filter: { type: $type }, first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes { address owner { __typename ... on AddressOwner { address { address } } } asMoveObject { contents { json type { repr } } } } } }',
      variables: { type },
      name: 'objects',
      list: (data) => asObject(data.objects, 'objects'),
      entry: (node, i) => {
        const path = `holders of ${type}[${i}]`;
        const object = asObject(node, path);
        const contents = asObject(asObject(object.asMoveObject, `${path}.asMoveObject`).contents, `${path}.contents`);
        const owner = object.owner as { __typename?: unknown; address?: { address?: unknown } } | null | undefined;
        return {
          address: asString(object.address, `${path}.address`),
          type: asString(asObject(contents.type, `${path}.type`).repr, `${path}.type.repr`),
          json: contents.json,
          owner: owner?.__typename === 'AddressOwner' && typeof owner.address?.address === 'string' ? owner.address.address : null,
        };
      },
      what: `holders of ${type}`,
    });
  }

  /** The last `count` transactions that touched an object, oldest first, each with its full JSON. */
  async transactionsTouching(objectId: string, count: number): Promise<ChainTransaction[]> {
    const data = await this.#query(
      'query($id: SuiAddress!, $n: Int!) { transactions(filter: { affectedObject: $id }, last: $n) { nodes { digest signatures { signatureBytes } transactionJson effects { timestamp status } } } }',
      { id: objectId, n: count },
    );
    return asArray(asObject(data.transactions, 'transactions').nodes, 'transactions.nodes').map((node, i) => transactionOf(node, `transactions of ${objectId}[${i}]`));
  }

  /**
   * Transactions an address sent, newest first, back to `sinceMs` or `maxCount` of them,
   * whichever comes first (a busy bot sends hundreds a day; the caller keeps what it has read).
   */
  async transactionsSentBy(address: string, sinceMs: number, maxCount: number): Promise<ChainTransaction[]> {
    const found: ChainTransaction[] = [];
    let before: string | null = null;
    while (found.length < maxCount) {
      const data = await this.#query(
        'query($a: SuiAddress!, $n: Int!, $before: String) { transactions(filter: { sentAddress: $a }, last: $n, before: $before) { pageInfo { hasPreviousPage startCursor } nodes { digest signatures { signatureBytes } transactionJson effects { timestamp status } } } }',
        { a: address, n: Math.min(50, maxCount - found.length), before },
      );
      const page = asObject(data.transactions, 'transactions');
      const nodes = asArray(page.nodes, 'transactions.nodes').map((node, i) => transactionOf(node, `transactions sent by ${address}[${i}]`));
      found.push(...nodes.reverse());
      const pageInfo = asObject(page.pageInfo, 'transactions.pageInfo');
      if (pageInfo.hasPreviousPage !== true || nodes.length === 0 || nodes[nodes.length - 1]!.atMs < sinceMs) break;
      before = asString(pageInfo.startCursor, 'transactions.pageInfo.startCursor');
    }
    return found;
  }

  /** The newest version of a package, from its original id, and the transaction that published it. */
  async latestPackage(originalId: string): Promise<{ address: string; version: number; published: ChainTransaction }> {
    const data = await this.#query(
      'query($p: SuiAddress!) { packageVersions(address: $p, last: 1) { nodes { address version previousTransaction { digest signatures { signatureBytes } transactionJson effects { timestamp status } } } } }',
      { p: originalId },
    );
    const [node] = asArray(asObject(data.packageVersions, 'packageVersions').nodes, 'packageVersions.nodes');
    const path = `package ${originalId}`;
    if (node === undefined) throw new Error(`${path}: the service does not know it`);
    const pkg = asObject(node, path);
    return {
      address: asString(pkg.address, `${path}.address`),
      version: asSafeInt(pkg.version, `${path}.version`),
      published: transactionOf(pkg.previousTransaction, `${path}.previousTransaction`),
    };
  }

  /** Name and value JSON of every dynamic field of an object (a table's entries). */
  async fieldValues(parentId: string): Promise<Array<{ name: unknown; value: unknown }>> {
    return paginate(this.#query, {
      text: 'query($id: SuiAddress!, $after: String) { address(address: $id) { dynamicFields(first: 50, after: $after) { pageInfo { hasNextPage endCursor } nodes { name { json } value { ... on MoveValue { json } } } } } }',
      variables: { id: parentId },
      name: 'dynamicFields',
      list: (data) => asObject(asObject(data.address, `address ${parentId}`).dynamicFields, `object ${parentId}.dynamicFields`),
      entry: (node) => {
        const field = node as { name?: { json?: unknown }; value?: { json?: unknown } } | null;
        return { name: field?.name?.json, value: field?.value?.json };
      },
      what: `fields of ${parentId}`,
    });
  }
}
