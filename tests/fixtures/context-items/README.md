# context-items fixtures

`long-note.md` is about 150,000 characters of Markdown with numbered headings and one marker per section (`LATE-0001`, …). It is over the per-item share of the budget for a model with a prompt limit of 128,000 tokens or less (such as Claude Haiku 4.5: budget 128,000 characters, 64,000 per item), so with such a model selected for the conversation the chip shows "reference" and the agent has to read the note to answer about a late section. Models with a larger limit (most current ones, about 900,000 tokens) take it inline.

Copy it into the dev vault for the UI checks (never write it through `eval`), and remove it afterwards:

```bash
cp tests/fixtures/context-items/long-note.md "$HOME/Projects/data-engineering-wiki-main/long-note.md"
rm "$HOME/Projects/data-engineering-wiki-main/long-note.md"
```
