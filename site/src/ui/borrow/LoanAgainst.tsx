import type { ReactNode } from 'react';
import { SCALLOP_BOOST_NOTE, TODAY_LOAN_NOTE } from '../../core/data/words.ts';
import { BORROW_TABLE_TEXT, LOAN_TEXT, useLoansAgainst, type AgainstPage, type LoanFieldView, type LoanResultRow, type CoinLoan } from '../../core/views/borrow.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import AmountNote from '../AmountNote.tsx';
import ChoiceTabs from '../ChoiceTabs.tsx';
import { OpenLink } from '../Links.tsx';
import ListingTable, { type ListingColumn } from '../ListingTable.tsx';
import { AppIcon, CoinIcon, LogoName } from '../Logo.tsx';
import { RateFigure, withAppColumn } from '../coin/rankedColumns.tsx';
import '../coin/CoinPage.css';
import '../coin/CoinTable.css';
import '../coin/CoinTables.css';
import '../Type.css';
import './LoanAgainst.css';

/**
 * LoanAgainst: the body of /borrow/against-sui and /borrow/against-btc under their static head: the
 * dated answer, the coin put up where there are several (every bitcoin coin), the calculator (coin put
 * up, dollars borrowed: the yearly cost and the liquidation price on every app) and every stablecoin
 * loan against the coin with its terms. All of it is in the built page, the
 * calculator at its starting amounts; the rates refresh every minute.
 *
 *   <LoanAgainst client:load kind="sui" start="1000" />
 */
export default function LoanAgainst({ kind, start }: Pick<AgainstPage, 'kind' | 'start'>) {
  const view = useLoansAgainst(pageRates(), { kind, start });
  if (view === null) return <p className="cpage__lead">{typeset(LOAN_TEXT.nobody)}</p>;
  const { symbol } = view.held;
  return (
    <div className="cpage">
      <div className="cpage__answer">
        <p className="cpage__lead">
          As of <time dateTime={view.asOf.iso}>{view.asOf.stampText}</time>, {typeset(view.answer)}
        </p>
      </div>

      {view.options && (
        <ChoiceTabs
          label={BORROW_TABLE_TEXT.collateralLabel}
          legend={BORROW_TABLE_TEXT.collateralLegend}
          size="s"
          options={view.options}
          onChoose={view.choose}
          render={(option) => (
            <>
              <CoinIcon symbol={view.options!.find((one) => one.id === option.id)!.symbol} size="s" decorative />
              <span className="loan__choice">{option.label}</span>
            </>
          )}
        />
      )}

      <section className="loan" aria-labelledby="loan-title">
        <h2 className="loan__title" id="loan-title">
          {LOAN_TEXT.heading(symbol)}
        </h2>
        <div className="loan__fields">
          <Field id="loan-held" label={LOAN_TEXT.heldLabel} unit={symbol} field={view.amount} />
          <Field id="loan-usd" label={LOAN_TEXT.loanLabel} unit={LOAN_TEXT.loanUnit} field={view.loan} />
        </div>
        <ListingTable caption={LOAN_TEXT.caption(symbol)} columns={resultColumns(symbol)} rows={view.results} rowKey={(row) => row.id} plain className="ctable" />
        <p className="cpage__more-lead">{typeset(LOAN_TEXT.note)}</p>
        {view.onward && (
          <p className="cpage__more-lead">
            {typeset(view.onward.text)} <a href={view.onward.href}>{view.onward.linkText}</a>.
          </p>
        )}
      </section>

      <section className="cpage__offers" aria-labelledby="loans-title">
        <div className="cpage__band">
          <h2 className="headline headline--section" id="loans-title">
            {BORROW_TABLE_TEXT.againstHeading(symbol)}
          </h2>
          <p className="cpage__asof">{view.asOf.text}</p>
        </div>
        <ListingTable caption={BORROW_TABLE_TEXT.againstCaption(symbol)} columns={loanColumns(view.rewards, symbol)} rows={view.loans} rowKey={(row) => row.id} plain className="ctable" />
        {view.room !== '' && <p className="coin__note">{typeset(view.room)}</p>}
        {view.scallopBonus && <p className="coin__note">{typeset(SCALLOP_BOOST_NOTE)}</p>}
        {view.loans.some((row) => row.todayText !== null) && <p className="coin__note">{typeset(TODAY_LOAN_NOTE)}</p>}
      </section>
    </div>
  );
}

function Field({ id, label, unit, field }: { id: string; label: string; unit: string; field: LoanFieldView }) {
  const note = `${id}-note`;
  return (
    <div className="loan__ask">
      <label className="loan__label" htmlFor={id}>
        {label}
      </label>
      <div className="loan__field">
        <input
          id={id}
          className="loan__input"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={field.text}
          aria-describedby={note}
          onChange={(event) => field.type(event.target.value)}
        />
        <span className="loan__unit">{unit}</span>
      </div>
      <AmountNote id={note} note={field.note} refusals={field.refusals} />
    </div>
  );
}

/** The app and the coin it lends, as a row's title: "NAVI, USDC". */
function AppAndCoin({ row, open }: { row: { href: string | null; protocol: string; name: string; symbol: string }; open?: ReactNode }) {
  return (
    <span className="loan__app">
      <LogoName href={row.href} className="ctable__name hit" icon={<AppIcon protocol={row.protocol} size="s" decorative />}>
        {row.name}
      </LogoName>{' '}
      <span className="loan__coin">
        <CoinIcon symbol={row.symbol} size="s" decorative />
        {row.symbol}
      </span>
      {open && <> <span className="loan__open">{open}</span></>}
    </span>
  );
}

function resultColumn(id: string, label: string, span: number, phoneLabel: string, text: (row: LoanResultRow) => string | null): ListingColumn<LoanResultRow> {
  return { id, label, align: 'end', span, phoneLabel, cell: (row) => <span className="ctable__part">{text(row) ?? BORROW_TABLE_TEXT.none}</span> };
}

const resultColumns = (symbol: string): ListingColumn<LoanResultRow>[] => [
  { id: 'app', label: LOAN_TEXT.app, title: true, span: 3.4, cell: (row) => <AppAndCoin row={row} open={row.open && <OpenLink link={row.open} />} /> },
  {
    id: 'net',
    label: LOAN_TEXT.net,
    align: 'end',
    span: 1.9,
    phone: 'figure',
    cell: (row) => (row.refusal === null ? <strong className="ctable__total">{row.netText}<span className="loan__per">{LOAN_TEXT.perYear}</span></strong> : <span className="loan__refusal">{row.refusal}</span>),
  },
  resultColumn('cost', LOAN_TEXT.cost, 1.4, 'loan costs', (row) => row.costText),
  resultColumn('earns', LOAN_TEXT.earns(symbol), 1.4, `your ${symbol} earns`, (row) => row.earnsText),
  resultColumn('price', LOAN_TEXT.price(symbol), 1.7, 'liquidated at', (row) => row.priceText),
  resultColumn('fall', LOAN_TEXT.fall(symbol), 1.2, 'may fall', (row) => row.fallText),
  resultColumn('penalty', LOAN_TEXT.penalty, 1.2, 'penalty', (row) => row.penaltyText),
];

function loanColumns(rewards: boolean, symbol: string): ListingColumn<CoinLoan>[] {
  const figure = (id: string, label: string, span: number, phoneLabel: string, cell: (row: CoinLoan) => string, extra = ''): ListingColumn<CoinLoan> => ({
    id,
    label,
    align: 'end',
    span,
    phoneLabel,
    cell: (row) => <span className={`ctable__part ${extra}`.trim()}>{typeset(cell(row))}</span>,
  });
  const figures: ListingColumn<CoinLoan>[] = [
    figure('interest', BORROW_TABLE_TEXT.interest, 1.1, 'interest', (row) => `${row.interestText}%`),
    ...(rewards ? [figure('rewards', BORROW_TABLE_TEXT.rewards, 1.3, 'rewards', (row) => (row.rewardText === null ? BORROW_TABLE_TEXT.none : `${row.rewardText}%`), 'ctable__part--rewards')] : []),
    {
      id: 'cost',
      label: BORROW_TABLE_TEXT.cost,
      align: 'end',
      span: 1.3,
      phone: 'figure',
      cell: (row) => <RateFigure text={typeset(`${row.costText}%`)} best={row.best} today={row.todayText === null ? null : typeset(row.todayText)} />,
    },
    figure('fee', BORROW_TABLE_TEXT.fee, 0.9, 'fee', (row) => row.feeText),
    figure('most', BORROW_TABLE_TEXT.most, 1.4, 'up to, per $100', (row) => row.mostText),
    figure('earns', BORROW_TABLE_TEXT.earns(symbol), 1.4, `your ${symbol} earns`, (row) => row.earnsText),
    figure('room', BORROW_TABLE_TEXT.room, 1.2, 'left', (row) => row.roomText),
  ];
  return withAppColumn(BORROW_TABLE_TEXT.app, (row) => <AppAndCoin row={row} open={<OpenLink link={row.open} main={row.best} />} />, figures);
}
