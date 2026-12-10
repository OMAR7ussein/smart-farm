# Smart Farm

**English** | [العربي](README.ar.md)

Farm, plot and irrigation management platform, built around a 1:50 maquette of a 6-plot farm. Farmers watch
soil moisture, the tank and the pump, and water their plots by hand, by time, on a schedule or automatically.
A Raspberry Pi 4 at the farm drives the valves and the pump and reports to the website over MQTT.

## Contents
- [Architecture](#architecture)
- [Tech stack](#tech-stack)
- [Folder structure](#folder-structure)
- [Requirements](#requirements)
- [Setup from zero (Windows)](#setup-from-zero-windows)
- [Running everything](#running-everything)
- [3D maquette simulator](#3d-maquette-simulator)
- [Tests](#tests)
- [Raspberry Pi](#raspberry-pi)
- [Production deploy and backups](#production-deploy-and-backups)
- [Troubleshooting](#troubleshooting)

## Architecture

```
 Browser (React app)  ──HTTP /api──▶  server (Express + PostgreSQL)
        ▲                                   │  ▲
        └──── live updates (SSE) ───────────┘  │ MQTT (commands, settings, schedules ▼ / readings, events ▲)
                                               ▼
                                     Mosquitto broker
                                               ▲
                                               │ MQTT
                         Raspberry Pi 4  (pi/main.py, real hardware)
                     or  laptop simulator (pi/simulator.py, pi/simulator-3d/run.py)
```

- **client/**: the website. In development Vite proxies `/api` to the server, so app and API share one origin.
- **server/**: the API, the database, background jobs (subscription reminders, weekly report) and the MQTT bridge
  that sends commands, settings and schedules to the Pi and stores what it reports.
- **pi/**: the controller. It runs the irrigation on its own (schedules and automatic mode keep working when the
  server is down) and buffers readings while offline. The MQTT contract is in [pi/docs/MQTT.md](pi/docs/MQTT.md).
- **Simulators**: the same Pi code with simulated hardware. `pi/simulator-3d/` adds a 3D view of the maquette
  with test controls; to the website it is a real Pi.
- **Broker**: every connection needs an account, and the ACL (`pi/deploy/acl`) lets the server only send commands and
  a device only publish its own reports. Development: port 1884 on the laptop. Production: TLS on 8883.

## Tech stack

| Part | Stack |
|------|-------|
| client | React 19, Vite, Tailwind CSS 4, React Router, Recharts, oxlint |
| server | Node.js 20.19+, Express 5, Prisma 7, PostgreSQL 17, Zod, mqtt.js, pino, Vitest |
| pi | Python 3.11+, paho-mqtt, SQLite, gpiozero / lgpio, ADS1115 (Adafruit), pytest |
| 3D simulator | three.js, Vite, websockets (Python) |
| Broker | Mosquitto 2 |
| Production | Docker Compose, Caddy (HTTPS), rclone (encrypted off-site backups) |

## Folder structure

```
.
├── client/                 # website (React + Vite)
│   ├── src/                #   pages, components, i18n (ar/en), API client
│   └── public/             #   icons, PWA manifest, service worker
├── server/                 # API (Express + Prisma)
│   ├── src/                #   routes, services, MQTT bridge, emails, jobs
│   ├── prisma/             #   schema, migrations, seed
│   ├── scripts/            #   backup / restore / dev data cleanup
│   └── tests/              #   Vitest (uses its own test database)
├── pi/                     # Raspberry Pi controller (Python)
│   ├── smartfarm/          #   app, irrigation engine, scheduler, storage, hardware (real / sim)
│   ├── simulator-3d/       #   3D maquette simulator (run.py + three.js page) and DEMO.md
│   ├── tools/              #   hardware tests, calibration, send_cmd.py
│   ├── tests/              #   pytest
│   ├── deploy/             #   systemd service, Mosquitto config + ACL
│   └── docs/               #   MQTT contract, Arabic Raspberry Pi guide
├── deploy/                 # production: Caddyfile, Mosquitto (TLS)
├── docker-compose.yml      # production only
├── dev-start.ps1           # start the whole dev setup (4 windows)
├── dev-stop.ps1            # stop it
└── DEPLOY.md               # production deploy, backups, restore
```

## Requirements

| Tool | Version | Install (PowerShell) |
|------|---------|----------------------|
| Node.js | 20.19+ (tested on 24) | `winget install OpenJS.NodeJS.LTS` |
| PostgreSQL | 17 | `winget install PostgreSQL.PostgreSQL.17` |
| Python | 3.11+ (tested on 3.12) | `winget install Python.Python.3.12` |
| Mosquitto | 2.x | `winget install EclipseFoundation.Mosquitto` (or the installer from mosquitto.org) |
| Git | any | `winget install Git.Git` |
| GitHub CLI (optional) | any | `winget install GitHub.cli` |

Close and reopen the terminal after installing, so the new commands are found. Docker is only used on the
production server, not on the laptop.

## Setup from zero (Windows)

All commands are PowerShell, starting in the project folder (the one with this README).

### 1. Database user and database (once)

`CREATEDB` is needed by `prisma migrate dev` (shadow database) and by the tests (they create `smartfarm_test`).

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h localhost `
  -c "CREATE USER smartfarm WITH PASSWORD '<strong password>' CREATEDB;" `
  -c "CREATE DATABASE smartfarm OWNER smartfarm ENCODING 'UTF8';"
```

### 2. Server

```powershell
cd server
Copy-Item .env.example .env
```

Fill in `server\.env`:
- `DATABASE_URL` and `TEST_DATABASE_URL`: the password from step 1 (the test database name must end in `_test`).
- `JWT_ACCESS_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
- `MQTT_URL=mqtt://localhost:1884` and any `MQTT_PASSWORD` (the dev broker account is created from it).
- `SEED_OWNER_EMAIL` / `SEED_OWNER_PASSWORD`, `SEED_DEMO_PASSWORD`, `SEED_DEVICE_SECRET` (any strong values).
- `SMTP_*` can stay empty: emails are then printed in the server log instead of being sent.

```powershell
npm install          # also generates the Prisma client
npm run db:migrate   # creates the tables
npm run db:seed      # Owner account (+ demo farm, accounts and Pi "dev-001" when SEED_DEMO=true)
cd ..
```

### 3. Client

```powershell
cd client
npm install
cd ..
```

Optional: to show the demo accounts on the login page, copy `client\.env.example` to
`client\.env.development.local` and fill it in (development only).

### 4. Pi simulator and 3D page

```powershell
cd pi
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt -r simulator-3d\requirements.txt pytest
Copy-Item config.example.yaml config.sim.yaml
deactivate
cd simulator-3d
npm install
npm run build
cd ..\..
```

In `pi\config.sim.yaml` set:
- `mqtt.port: 1884`
- `device.id` = `SEED_DEVICE_ID` and `device.secret` = `SEED_DEVICE_SECRET` from `server\.env`

## Running everything

### One command

```powershell
powershell -ExecutionPolicy Bypass -File .\dev-start.ps1
```

It checks the settings, then opens 4 windows in order and waits for each one:

| Window | Port | URL |
|--------|------|-----|
| MQTT broker (passwords + ACL) | 1884 | – |
| server | 4000 | http://localhost:4000/api/health |
| website | 5173 | http://localhost:5173 |
| 3D simulator | 8090 | http://localhost:8090 |

Anything already running is left alone (no second copy). Stop everything with:

```powershell
powershell -ExecutionPolicy Bypass -File .\dev-stop.ps1
```

The broker's password file is made in `.dev\` (not in git) from `server\.env` and `pi\config.sim.yaml`
each time it starts, so the passwords always match.

### By hand (4 terminals)

```powershell
# 1. broker: run dev-start.ps1 once to create .dev\mosquitto\, then
& "C:\Program Files\mosquitto\mosquitto.exe" -c .dev\mosquitto\mosquitto.conf
# 2. server
cd server; npm run dev
# 3. website
cd client; npm run dev
# 4. 3D simulator (or: python simulator.py config.sim.yaml for the simulator without the 3D page)
cd pi; .venv\Scripts\activate; python simulator-3d\run.py config.sim.yaml
```

Log in at http://localhost:5173 with the seed accounts from `server\.env`.

## 3D maquette simulator

`pi/simulator-3d/run.py` runs the real Pi code with simulated hardware and serves a 3D view of the maquette:
valves, pump, water moving in the hoses, tank level, soil moisture, the current run and the automatic cycle.
Its side panel changes the simulated hardware: plot moisture, tank level, faults (dead sensors, no water, pump
failure, network down) and time speed. Details in [pi/README.md](pi/README.md#3d-maquette-simulator); the demo
script for the discussion is [pi/simulator-3d/DEMO.md](pi/simulator-3d/DEMO.md).

## Tests

```powershell
cd server; npm test                    # API tests (Vitest, uses TEST_DATABASE_URL; creates it on the first run)
cd client; npm run lint; npm run build # lint + production build
cd pi; .venv\Scripts\activate; python -m pytest -q tests
```

GitHub Actions runs the same three on every push and pull request (`.github/workflows/ci.yml`).

## Raspberry Pi

Step-by-step setup in Arabic, from a new Pi to a running service: [pi/docs/دليل_تشغيل_الراسبيري.md](pi/docs/دليل_تشغيل_الراسبيري.md).
Code layout, design rules and the laptop simulator: [pi/README.md](pi/README.md). MQTT contract: [pi/docs/MQTT.md](pi/docs/MQTT.md).

## Production deploy and backups

[DEPLOY.md](DEPLOY.md): Docker Compose on a Linux server (Caddy with HTTPS, PostgreSQL, Mosquitto with TLS),
broker accounts, adding a Raspberry Pi, updates, and a free Oracle Cloud VM option. Settings live in
`.env.production` (from `.env.production.example`, never committed).

Backups (also in DEPLOY.md): every day the database and `server/uploads` are saved locally (14 days) and an
encrypted copy goes to Google Drive with rclone (30 days); the Owner gets an email if it fails.
`npm run backup` / `npm run restore` in `server/`.

## Troubleshooting

| Problem | Cause and fix |
|---------|---------------|
| `npm error enoent Could not read package.json` | npm was run in the wrong folder. Run it inside `server`, `client` or `pi\simulator-3d` (each has its own `package.json`), not in the project root. |
| `gh : The term 'gh' is not recognized` | GitHub CLI not installed or the terminal was opened before installing it. `winget install GitHub.cli`, then open a new terminal and `gh auth login`. The 8-character device code is shown in that terminal (not in your authenticator app). |
| `ModuleNotFoundError: No module named 'paho'` / `'websockets'` / `'yaml'` | Python packages not installed in the Python you are using. Activate the venv (`pi\.venv\Scripts\activate`) and `pip install -r requirements.txt -r simulator-3d\requirements.txt`. |
| The website shows the device offline, or a command says "The server isn't connected to the devices right now" | The broker is not running on 1884, or the ports differ. Run `dev-start.ps1` (it starts what is missing and checks that `server\.env` `MQTT_URL` and `config.sim.yaml` `mqtt.port` are both 1884). The Windows Mosquitto service on 1883 is a different broker. |
| `MQTT connect refused: Not authorized` | The device id/secret in `config.sim.yaml` differ from `SEED_DEVICE_ID` / `SEED_DEVICE_SECRET` in `server\.env`. Fix them, then `dev-stop.ps1` and `dev-start.ps1` (the broker passwords are remade on start). |
| `EADDRINUSE` / "address already in use" / port busy | Another copy is already running. `dev-stop.ps1` stops everything on 1884, 4000, 5173 and 8090. To see who holds a port: `Get-NetTCPConnection -LocalPort 4000 -State Listen \| Select OwningProcess`. |
| `running scripts is disabled on this system` | Start the scripts with `powershell -ExecutionPolicy Bypass -File .\dev-start.ps1`. |
| `The 3D page is not built yet` | `cd pi\simulator-3d; npm install; npm run build` (the build is not in git). |
| Server stops with `Invalid environment configuration` | A required value in `server\.env` is missing or wrong; the message names it. Compare with `server\.env.example`. |
| Tests: `TEST_DATABASE_URL must point to a database whose name ends with "_test"` | Set `TEST_DATABASE_URL` in `server\.env` to a separate database ending in `_test`. |
