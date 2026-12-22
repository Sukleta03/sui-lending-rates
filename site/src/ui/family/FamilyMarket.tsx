import type { Group } from '../../core/data/strategy.ts';
import {
  AMOUNT_LABEL,
  SCOPE_GROUP_LABEL,
  START_GROUP_LABEL,
  START_LABEL,
  tableFinePrint,
  useLoopTable,
} from '../../core/views/loop-table.ts';
import type { PastAverage } from '../../core/views/loop/history.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import AmountNote from '../AmountNote.tsx';
import ChoiceTabs from '../ChoiceTabs.tsx';
import { JumpLink } from '../Links.tsx';
import { CoinIcon } from '../Logo.tsx';
import LoopListing, { HealthLegend, withPast } from '../LoopListing.tsx';
import './FamilyMarket.css';

/** Phones and tablets (up to 1023 px): the listing shows this many rows, then a button for the rest. */
const FOLD_FIRST_ROWS = 12;

/**
 * The market of a family page: the core's loop table (useLoopTable) set as the page's hero. The
 * filters are section tabs (kind of loop; the coin you hold, with its logo), a field takes the amount
 * the rates are worked out for, and the listing sorts
 * by its heads (rows slide to their new places as plates). A family with no loop shows the core's sentence alone.
 *
 *   <FamilyMarket client:load groupId="stable" caption="All Stablecoin loops" averages={averages} />
 */
export default function FamilyMarket({
  groupId,
  caption,
  averages,
}: {
  groupId: Group['id'];
  caption: string;
  /** The loops' averages of the last 90 days, from the build. */
  averages: Record<string, PastAverage>;
}) {
  const initial = pageRates();
  const { view, state, amount, setAmount, setScope, setStart, setSort, unfolded, unfold } = useLoopTable(initial, groupId);

  if (view.empty) {
    return (
      <div className="market market--empty">
        <p className="market__empty" role="status">
          {typeset(view.emptyText ?? '')}
        </p>
        {view.emptyLink && <JumpLink href={view.emptyLink.href}>{view.emptyLink.text}</JumpLink>}
      </div>
    );
  }

  const aprLabel = view.sortColumns.find((column) => column.id === 'apr')?.label;

  return (
    <div className="market">
      <div className="market__bar">
        <ChoiceTabs label={SCOPE_GROUP_LABEL} options={view.scopes} onChoose={setScope} />
        {view.startOptions && (
          <ChoiceTabs
            label={START_GROUP_LABEL}
            legend={START_LABEL}
            size="s"
            options={view.startOptions}
            onChoose={setStart}
            className="market__starts"
            render={(option) => (
              <>
                {option.id !== null && <CoinIcon symbol={option.id} size="s" decorative />}
                <span>{option.label}</span>
              </>
            )}
          />
        )}
        <div className="market__amount">
          <label className="market__label" htmlFor="loops-amount">
            {AMOUNT_LABEL}
          </label>
          <span className="market__field">
            <span aria-hidden="true">$</span>
            <input
              id="loops-amount"
              className="market__input"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              value={amount.text}
              aria-describedby="loops-amount-note"
              onChange={(event) => setAmount(event.target.value)}
            />
          </span>
          <AmountNote id="loops-amount-note" note={amount.note} refusals={amount.refusals} />
        </div>
      </div>
      <LoopListing
        caption={caption}
        rows={withPast(view.rows, averages)}
        sort={state.sort}
        aprLabel={aprLabel}
        onSort={setSort}
        countText={view.countText}
        emptyText={view.noMatchText}
        fold={FOLD_FIRST_ROWS}
        unfolded={unfolded}
        onUnfold={unfold}
        className="market__listing"
      />
      <HealthLegend />
      <p className="loops__fine market__fine">{typeset(tableFinePrint(state.amountUsd))}</p>
    </div>
  );
}
