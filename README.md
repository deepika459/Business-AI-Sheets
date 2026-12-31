# Business Insight AI

Turns an Excel, CSV or PDF file into charts, with a chat helper.

## Start it

1. Double-click **Start-Website.bat**.
2. The website opens at http://localhost:3000
3. Keep the black window open while you use it. Close it to stop.

Needs [Node.js](https://nodejs.org).

## Use it

1. **Overview** is the first page. Upload a file, try sample data, create a sheet, or open a database.
2. **Fix data** shows your whole sheet. Coloured rows need a look. Click a cell to type a value or pick a quick fix. **Fix all for me** does the suggested fixes. **Undo** takes a step back. Your original file never changes.
3. **See:** Trends, Compare, Share, Patterns, Make a chart, All data.
4. **Ask:** click any chart, or one bar on it, then ask a question.

## Who can see which database files

Edit these two small files with Notepad. Changes apply when you refresh the page.

- `config/user.json`: the person's name, organization and role. The role is `team member` or `manager`.
- `config/access.json`: the files everyone can open. Files not listed there are for managers only.

There is no sign-in yet: everyone who uses this computer is the person in `user.json`, and can edit it.
Add a real sign-in before sharing the site or relying on these rules for private data.

Works with PostgreSQL and MySQL, read only, up to 100,000 rows per file. Use a database account that can only read.

## Turn on Claude AI

Without it, the chat gives basic answers to simple questions such as "top 5 products by revenue".

In the chat, click **Connect Claude** and paste a key from
https://platform.claude.com/keys/api-keys. It is saved in the `.env` file here. Never share that file.

For developers: `ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart`

Claude charges per question. The default model is Claude Opus 5.6, which needs 30-day data retention.
To use another model, set `CLAUDE_MODEL` in `.env`.

**What is sent:** column names, common values, totals, your question and chart results. The file itself is not sent.

## Good to know

- PDFs need a real table with selectable text. Scanned photos can't be read.
- Files up to 50 MB.

## For developers

`npm start` runs it, `npm test` checks the calculations.
`tables.js` reads columns, `clean.js` cleans, `insights.js` does the sums, `charts.js` draws, `database.js` reads databases and checks access, `server.js` talks to Claude.
