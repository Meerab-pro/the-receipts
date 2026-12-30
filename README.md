# The Receipts

Charities tell you what they'll do with your money. This reads what they
already did with it.

Name a charity before you give. An agent finds it among hundreds of
near-identical registered names, opens up to fifteen years of its own **IRS Form
990** filings, measures what is actually measurable, says how old the newest
filing is — and reports the figures without scoring them.

## The thing it refuses to do

The obvious version of this app rates charities by overhead: what share of a
dollar goes to "programmes" versus admin. That is the wrong thing to build.

In 2013 the three largest charity raters — **Charity Navigator, GuideStar and
the BBB Wise Giving Alliance** — wrote jointly to American donors asking them to
stop using the overhead ratio, because it says nothing about whether the work
succeeds and it punishes charities for paying staff, training people and keeping
records.

So this refuses to compute it, and explains why instead. There is a test that
fails the build if the code ever starts calculating that ratio, and a second
test that fails if any output ever contains *best*, *worst*, *recommend*,
*trustworthy*, *efficient*, *wasteful*, *scam* or *you should donate*.

## What it reports

- Money in, money out, and what was held at year end
- How many of the filed years covered themselves
- How many months of spending the year-end assets amount to — flagged clearly as
  **not** a cash reserve, since it includes buildings and restricted gifts
- Direction of travel: the last three filed years against the three before them
- **How stale the newest filing is**, which is usually one to two years

Every year on file is drawn as a sheet in a 3D stack, sized by that year's
spending, with deficit years in gold.

## Where it stops

- **Not in its records** — it holds a fixed set of charities and will not
  describe one it has no filings for
- **Fewer than four filed years** — too short to show a direction
- **Fewer than six filed years** — no trend is calculated at all
- **More than one match** — it shows them with city and EIN and makes you choose
  rather than guessing which "Red Cross" you meant

## Data

IRS Form 990 financial data via
[ProPublica's Nonprofit Explorer API](https://projects.propublica.org/nonprofits/api/),
collected once and shipped with the page. The API sends no CORS header, so a
browser cannot call it live — which is why the data is baked in, and why the
whole thing works offline with no key and no account.

Figures are as each charity reported them about itself. Nothing here is audited.
US charities only. This is not advice, and no filing can tell you whether a
charity is good at the thing it exists to do.

## Running it

```
python3 -m http.server 8000
```

Tests:

```
node --test tests/
```

## Honest credits

The idea and the code were produced with AI assistance (Claude Code). The filing
data was not generated — it was downloaded from ProPublica and parsed. No user
testing has been done.
