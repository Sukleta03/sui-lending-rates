# The social bot

`src/social/` drafts posts for the project's X account and helps answer on Reddit, with its owner
(the person who runs it) approving. Tests: `test/social-*.test.ts`. It runs as
`deploy/sui-lending-rates-social.service`, with settings in `deploy/social.env.example`. It is
optional: the collector and the site do not need it.

## Posts

- Every 48 hours (from 13:00 UTC) it picks a topic from the published site's own data: the best
  stablecoin deposits, the best loops (which must name the liquidation risk), deposit rates that
  moved since the last post, or one app's rating (which must say it is our own opinion).
- The code builds the facts and a bar chart. Claude (`claude-opus-5-5`) writes the words, with the
  account's last posts and their likes and reposts, the owner's edits and turned-down drafts, and
  the week's Sui news (web search) as background.
- **The code checks the text.** Every rate, leverage and dollar figure must be a fact's value with
  its unit; no selling, promising, predicting or @mentions; at most one hashtag; X's 280
  characters with the footer. The footer (the page's link and "not financial advice") is added by
  the code. A refused text goes back to Claude with the reasons, three tries at most.
- The draft goes to the owner's Telegram chat as picture and text with Publish, New draft and
  Reject. A reply to it replaces the text (with a warning, not a refusal).
- **Publish re-reads the site** and refuses a draft whose printed figures moved (half a rate
  point, or 2.5% of a large rate). Otherwise it uploads the picture and posts through Buffer, which
  holds the X connection (no paid X API). A draft is marked before Buffer is asked, so a lost
  answer never posts it twice. Buffer's link and X's figures follow for 21 days. A draft expires
  after 12 hours.
- `SOCIAL_AUTO_KINDS` lets chosen kinds go out without asking; it is empty by default.

## Reddit

Any other message to the bot is taken as a Reddit question. It answers with a drafted reply and a
disclosure line, for the owner to post from their own account. Reddit closed its API to new apps
and its rules ban automated promotion, so the bot never posts there.

## Commands

In the chat: `/draft [deposits|loops|movers|rating]`, `/status`, `/help`.

```
node src/cli/social.ts try [kind]           # one draft's facts and chart into social-try/, nothing sent
node src/cli/social.ts try [kind] --write   # and its words from Claude (needs ANTHROPIC_API_KEY)
node src/cli/social.ts buffer               # the Buffer organization and X channel it would post to
node src/cli/social.ts run                  # the service
```

The command does not load `.env` by itself; `node --env-file=.env src/cli/social.ts ...` does.

## State

Drafts, posts and the Telegram offset are one JSON file with the pictures beside it, in
`SOCIAL_STATE_DIR` (on the server `/srv/sui-lending-rates/run/social`: create it, owned by
`lendingrates`, before the first start; the unit may write nowhere else). `TELEGRAM_CHAT_ID` is
the owner's user id: only their private chat with the bot is answered. Keys never go into the
repository.
