# Reports

Open **Reports** in the sidebar, pick a period (or any custom dates, up to 5 years) and download it.

| File | Contains |
| --- | --- |
| PDF | Summary and savings rate, comparison with the previous period, month by month, spending and income by category, largest expenses, budgets, savings goals, and the latest 400 transactions |
| CSV | Every transaction in the period (`Date, Type, Category, Description, Amount`), expenses as negative numbers, UTF-8 with a BOM so Excel opens it correctly |

- Amounts use the currency selected at the top of the app, converted with the same rates as the rest of the app.
- Dates are UTC calendar days, like every other page. The "to" date is included.
- Descriptions starting with `=`, `+`, `-` or `@` are prefixed with `'` in the CSV so a spreadsheet never runs them as formulas.
- The PDF uses a built-in font, so characters outside Latin-1 (for example Devanagari) print as `?`. The CSV keeps them.
- Downloads are limited to 20 a minute per user.

## API

All routes need the usual `Authorization: Bearer <token>` header.

- `GET /api/reports/preview?from=YYYY-MM-DD&to=YYYY-MM-DD&currency=GBP` returns the report data as JSON.
- `GET /api/reports/download?format=pdf|csv&from=...&to=...&currency=GBP` returns the file.

Code: `server/reports/` (period, builder, csv, pdf), `server/controllers/reportController.js`, `client/src/pages/Reports.jsx`.
Tests: `server/tests/reports.test.js` (the database checks need `TEST_MONGO_URI`).
