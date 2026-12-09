# Smart Farm

Farm, plot and irrigation management platform, built around a 1:50 maquette of a 6-plot farm.

| Folder    | What it is                                                                  |
|-----------|-----------------------------------------------------------------------------|
| `client/` | Web app — React + Vite                                                      |
| `server/` | API — Node.js (Express) + PostgreSQL (Prisma)                               |
| `pi/`     | Raspberry Pi 4 controller (Python) + laptop simulator *(not written yet)*   |

## Requirements

- Node.js 20.19+ (tested on 24)
- PostgreSQL 17, installed natively for development (`winget install PostgreSQL.PostgreSQL.17`).
  Docker is only used on the production server.
- Python 3.11+ and Mosquitto (for `pi/` and the simulator)

## 1. Database (development, native PostgreSQL)

Create the app's database user once (`CREATEDB` is needed by `prisma migrate dev` for its shadow database):

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h localhost `
  -c "CREATE USER smartfarm WITH PASSWORD '<strong password>' CREATEDB;" `
  -c "CREATE DATABASE smartfarm OWNER smartfarm ENCODING 'UTF8';"
```

## 2. Server

```powershell
cd server
Copy-Item .env.example .env   # fill in DATABASE_URL, SEED_* passwords and SEED_DEVICE_SECRET
npm install                   # also generates the Prisma client
npm run db:migrate            # applies prisma/migrations
npm run db:seed               # Owner account (+ demo farm, accounts and Pi if SEED_DEMO=true)
npm run dev                   # http://localhost:4000/api/health
```

With `SMTP_HOST` empty, emails (invites, password resets) are not sent: their text, including the link, is printed in the server log.

### Tests

The tests use their own database (`TEST_DATABASE_URL`, its name must end in `_test`). The first run creates it (the `smartfarm` user has `CREATEDB`) and applies the migrations; tables are emptied between tests. Never point it at a real database.

```powershell
cd server
npm test
```

## 3. Client

```bash
cd client
npm install
npm run dev                   # http://localhost:5173
```

> The client still runs on mock data until step 4 of the plan connects it to the API.
