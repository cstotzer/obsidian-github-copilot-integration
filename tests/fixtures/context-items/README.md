# context-items fixtures

`long-note.md` is about 150,000 characters of Markdown with numbered headings and one marker per section (`LATE-0001`, …). It is larger than the chat's context budget, so the chip shows "reference" and the agent has to read the note to answer about a late section.

Copy it into the dev vault for the UI checks (never write it through `eval`), and remove it afterwards:

```bash
cp tests/fixtures/context-items/long-note.md "$HOME/Projects/data-engineering-wiki-main/long-note.md"
rm "$HOME/Projects/data-engineering-wiki-main/long-note.md"
```
