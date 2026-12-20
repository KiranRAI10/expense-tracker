# Ledger: Expense Tracker

A MERN application for personal and household finances. It extends the open-source
[expense tracker by Huma412](https://github.com/Huma412/expense-tracker).

## Features

- Transactions, categories and dashboard
- Savings goals
- Multiple currencies
- Budgets with forecasts and alerts
- Rule-based chat assistant
- Shared households with owner, admin, member and viewer roles
- Activity log
- PDF and CSV reports

## Requirements

- Node.js 24 (the version used by CI) and npm
- MongoDB, either local (6.0 is used by CI) or a MongoDB Atlas cluster

## Setup

### 1. Get the code

```bash
git clone https://github.com/KiranRAI10/expense-tracker.git
cd expense-tracker
```

### 2. Server

```bash
cd server
npm install
cp .env.example .env
```

Edit `server/.env`:

| Variable | Meaning |
| --- | --- |
| `PORT` | Server port, `5000` by default |
| `MONGO_URI` | MongoDB connection string |
| `JWT_SECRET` | A long random string used to sign login tokens |
| `JWT_EXPIRES_IN` | How long a login lasts, for example `7d` |
| `CLIENT_URL` | Address of the web app, `http://localhost:5173` by default |

Add the default categories, then start the server:

```bash
npm run seed
npm run dev
```

### 3. Client

In a second terminal, from the project folder:

```bash
cd client
npm install
cp .env.example .env
npm run dev
```

Open <http://localhost:5173> and sign up. `VITE_API_URL` in `client/.env` must
point to the server, `http://localhost:5000/api` by default.

### 4. Sample data (optional)

After signing up, from the `server` folder:

```bash
npm run seed:user -- your-email@example.com
```

Never commit a `.env` file.

## Tests

Run from the `server` folder. API and database tests need a MongoDB to test
against and are skipped without `TEST_MONGO_URI`. Use a local database, not your
real one. One live-update test also needs the client packages installed.

macOS, Linux or Git Bash:

```bash
TEST_MONGO_URI=mongodb://127.0.0.1:27017/expense-test npm test
```

Windows PowerShell:

```powershell
$env:TEST_MONGO_URI="mongodb://127.0.0.1:27017/expense-test"; npm test
```

## Continuous integration

GitHub Actions ([.github/workflows/ci.yml](.github/workflows/ci.yml)) runs the
server tests, and lints and builds the client, on every push and pull request.
