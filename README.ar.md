<div dir="rtl">

# Smart Farm

[English](README.md) | **العربي**

منصة لإدارة المزرعة والأحواض والري، معمولة على ماكيت مزرعة فيها 6 أحواض بمقياس 1:50. صاحب المزرعة بيتابع رطوبة
التربة والتانك والطلمبة، وبيروي الأحواض بإيده، أو بالوقت، أو بمواعيد، أو أوتوماتيك.
في المزرعة فيه Raspberry Pi 4 هو اللي بيفتح ويقفل المحابس ويشغّل الطلمبة، وبيبعت كل حاجة للموقع عن طريق MQTT.

## المحتويات
- [المشروع متقسم إزاي](#المشروع-متقسم-إزاي)
- [التقنيات](#التقنيات)
- [الفولدرات](#الفولدرات)
- [محتاج تسطّب إيه](#محتاج-تسطب-إيه)
- [التجهيز من الصفر على ويندوز](#التجهيز-من-الصفر-على-ويندوز)
- [التشغيل](#التشغيل)
- [محاكي الماكيت الـ 3D](#محاكي-الماكيت-الـ-3d)
- [الاختبارات](#الاختبارات)
- [الراسبيري](#الراسبيري)
- [الرفع على السيرفر والباك اب](#الرفع-على-السيرفر-والباك-اب)
- [مشاكل وحلولها](#مشاكل-وحلولها)

## المشروع متقسم إزاي

</div>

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

<div dir="rtl">

- **client/**: الموقع. وإحنا بنطوّر، Vite بيحوّل طلبات `/api` للسيرفر، فالموقع والـ API بيبقوا على نفس العنوان.
- **server/**: الـ API والداتابيز والحاجات اللي بتشتغل لوحدها في الخلفية (تفكير الاشتراكات والتقرير الأسبوعي)،
  وكمان الجزء اللي بيكلم الراسبيري بـ MQTT: بيبعتله الأوامر والإعدادات والمواعيد، وبيسجّل اللي بيوصل منه.
- **pi/**: كود الراسبيري. بيدير الري لوحده، فالمواعيد والأوتوماتيك بيكمّلوا حتى لو السيرفر وقع، ولو النت
  قطع بيحتفظ بالقراءات لحد ما يرجع. الاتفاق بين الراسبيري والسيرفر مكتوب في [pi/docs/MQTT.md](pi/docs/MQTT.md).
- **المحاكيات**: نفس كود الراسبيري بالظبط بس بهاردوير وهمي. `pi/simulator-3d/` فيه كمان شكل 3D للماكيت
  ولوحة للتجارب، والموقع بيتعامل معاه كأنه راسبيري حقيقي.
- **الـ broker**: كل اتصال لازم يبقى له يوزر وباسورد، وملف الصلاحيات (`pi/deploy/acl`) بيخلّي السيرفر
  يبعت أوامر بس، والجهاز يبعت قراياته هو بس. على اللاب بيبقى على بورت 1884، وعلى السيرفر الحقيقي بـ TLS على 8883.

## التقنيات

| الجزء | التقنيات |
|------|-------|
| client | React 19، Vite، Tailwind CSS 4، React Router، Recharts، oxlint |
| server | Node.js 20.19+، Express 5، Prisma 7، PostgreSQL 17، Zod، mqtt.js، pino، Vitest |
| pi | Python 3.11+، paho-mqtt، SQLite، gpiozero / lgpio، ADS1115 (Adafruit)، pytest |
| محاكي الـ 3D | three.js، Vite، websockets (Python) |
| Broker | Mosquitto 2 |
| السيرفر الحقيقي | Docker Compose، Caddy (HTTPS)، rclone (باك اب متشفّر بره السيرفر) |

## الفولدرات

</div>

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

<div dir="rtl">

## محتاج تسطب إيه

| البرنامج | النسخة | التسطيب (PowerShell) |
|------|---------|----------------------|
| Node.js | 20.19 أو أحدث (متجرّب على 24) | `winget install OpenJS.NodeJS.LTS` |
| PostgreSQL | 17 | `winget install PostgreSQL.PostgreSQL.17` |
| Python | 3.11 أو أحدث (متجرّب على 3.12) | `winget install Python.Python.3.12` |
| Mosquitto | 2.x | `winget install EclipseFoundation.Mosquitto` (أو من موقع mosquitto.org) |
| Git | أي نسخة | `winget install Git.Git` |
| GitHub CLI (مش لازم) | أي نسخة | `winget install GitHub.cli` |

بعد التسطيب اقفل التيرمنال وافتحه تاني، عشان يلاقي الأوامر الجديدة. الـ Docker بنستخدمه على السيرفر الحقيقي بس، مش على اللاب.

## التجهيز من الصفر على ويندوز

كل الأوامر PowerShell، وبتبدأ من فولدر المشروع (اللي فيه الملف ده).

### 1. يوزر وداتابيز في PostgreSQL (مرة واحدة)

صلاحية `CREATEDB` محتاجينها لـ `prisma migrate dev`، وكمان للاختبارات لأنها بتعمل داتابيز `smartfarm_test` لوحدها.

</div>

```powershell
& "C:\Program Files\PostgreSQL\17\bin\psql.exe" -U postgres -h localhost `
  -c "CREATE USER smartfarm WITH PASSWORD '<strong password>' CREATEDB;" `
  -c "CREATE DATABASE smartfarm OWNER smartfarm ENCODING 'UTF8';"
```

<div dir="rtl">

### 2. السيرفر

</div>

```powershell
cd server
Copy-Item .env.example .env
```

<div dir="rtl">

املا `server\.env`:
- `DATABASE_URL` و`TEST_DATABASE_URL`: بالباسورد اللي حطيته في خطوة 1. اسم داتابيز الاختبارات لازم يخلص بـ `_test`.
- `JWT_ACCESS_SECRET`: اعمله بالأمر ده: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
- `MQTT_URL=mqtt://localhost:1884`، وحط أي باسورد في `MQTT_PASSWORD` (يوزر الـ broker بيتعمل منه).
- `SEED_OWNER_EMAIL` / `SEED_OWNER_PASSWORD` و`SEED_DEMO_PASSWORD` و`SEED_DEVICE_SECRET`: أي قيم قوية.
- `SMTP_*` ممكن تسيبها فاضية، وساعتها الإيميلات بتتكتب في لوج السيرفر بدل ما تتبعت.

</div>

```powershell
npm install          # also generates the Prisma client
npm run db:migrate   # creates the tables
npm run db:seed      # Owner account (+ demo farm, accounts and Pi "dev-001" when SEED_DEMO=true)
cd ..
```

<div dir="rtl">

### 3. الموقع (client)

</div>

```powershell
cd client
npm install
cd ..
```

<div dir="rtl">

لو عايز حسابات التجربة تظهر في صفحة الدخول (اختياري): انسخ `client\.env.example` لـ
`client\.env.development.local` واملاه. ده للتطوير بس.

### 4. محاكي الراسبيري وصفحة الـ 3D

</div>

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

<div dir="rtl">

وفي `pi\config.sim.yaml` غيّر:
- `mqtt.port: 1884`
- `device.id` خليه زي `SEED_DEVICE_ID`، و`device.secret` زي `SEED_DEVICE_SECRET` اللي في `server\.env`

## التشغيل

### بأمر واحد

</div>

```powershell
powershell -ExecutionPolicy Bypass -File .\dev-start.ps1
```

<div dir="rtl">

الأمر بيراجع الإعدادات الأول، وبعدين بيفتح 4 شبابيك بالترتيب، ومستني كل واحد يشتغل قبل ما يفتح اللي بعده:

| الشباك | البورت | اللينك |
|--------|------|-----|
| الـ MQTT broker (بباسوردات وصلاحيات) | 1884 | – |
| السيرفر | 4000 | http://localhost:4000/api/health |
| الموقع | 5173 | http://localhost:5173 |
| محاكي الـ 3D | 8090 | http://localhost:8090 |

أي حاجة شغالة أصلًا مش بيشغّل منها نسخة تانية. ولقفل كله:

</div>

```powershell
powershell -ExecutionPolicy Bypass -File .\dev-stop.ps1
```

<div dir="rtl">

ملف باسوردات الـ broker بيتعمل في `.dev\` (ومش بيدخل git) من `server\.env` و`pi\config.sim.yaml`
كل مرة الـ broker بيشتغل، فالباسوردات دايمًا متطابقة.

### بإيدك (4 تيرمنالات)

</div>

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

<div dir="rtl">

ادخل على http://localhost:5173 بحسابات الـ seed اللي في `server\.env`.

## محاكي الماكيت الـ 3D

`pi/simulator-3d/run.py` بيشغّل كود الراسبيري الحقيقي بهاردوير وهمي، ومعاه صفحة فيها الماكيت 3D:
المحابس والطلمبة والميه وهي ماشية في الخراطيم ومستوى التانك ورطوبة الأحواض والري الشغال ودورة الأوتوماتيك.
واللوحة اللي على الجنب بتغيّر الهاردوير الوهمي: رطوبة الأحواض، ومستوى التانك، والأعطال (حساس واقف، مفيش ميه،
الطلمبة بايظة، النت مقطوع)، وسرعة الوقت. التفاصيل في [pi/README.md](pi/README.md#3d-maquette-simulator)، وسيناريو
العرض في المناقشة في [pi/simulator-3d/DEMO.md](pi/simulator-3d/DEMO.md).

## الاختبارات

</div>

```powershell
cd server; npm test                    # API tests (Vitest, uses TEST_DATABASE_URL; creates it on the first run)
cd client; npm run lint; npm run build # lint + production build
cd pi; .venv\Scripts\activate; python -m pytest -q tests
```

<div dir="rtl">

ونفس التلاتة دول بيشتغلوا على GitHub Actions مع كل push وكل pull request (`.github/workflows/ci.yml`).

## الراسبيري

دليل خطوة بخطوة بالعربي، من راسبيري جديد لحد ما الكود يشتغل لوحده: [pi/docs/دليل_تشغيل_الراسبيري.md](pi/docs/دليل_تشغيل_الراسبيري.md).
ترتيب الكود وقواعد التصميم والمحاكي على اللاب: [pi/README.md](pi/README.md). اتفاق الـ MQTT: [pi/docs/MQTT.md](pi/docs/MQTT.md).

## الرفع على السيرفر والباك اب

[DEPLOY.md](DEPLOY.md): تشغيل بـ Docker Compose على سيرفر Linux (Caddy بـ HTTPS، وPostgreSQL، وMosquitto بـ TLS)،
ويوزرات الـ broker، وإضافة راسبيري، والتحديثات، واختيار سيرفر مجاني على Oracle Cloud. الإعدادات في
`.env.production` (انسخه من `.env.production.example`، ومابيدخلش git أبدًا).

الباك اب (برضه في DEPLOY.md): كل يوم الداتابيز و`server/uploads` بيتحفظوا على السيرفر (14 يوم)، ونسخة متشفّرة
بتتبعت لـ Google Drive بـ rclone (30 يوم)، ولو حاجة فشلت الـ Owner بيوصله إيميل.
`npm run backup` و`npm run restore` في `server/`.

## مشاكل وحلولها

| المشكلة | السبب والحل |
|---------|---------------|
| `npm error enoent Could not read package.json` | شغّلت npm في فولدر غلط. شغّله جوه `server` أو `client` أو `pi\simulator-3d` (كل واحد فيهم له `package.json` بتاعه)، مش في فولدر المشروع الرئيسي. |
| `gh : The term 'gh' is not recognized` | الـ GitHub CLI مش متسطّب، أو التيرمنال كان مفتوح قبل ما تسطّبه. `winget install GitHub.cli` وافتح تيرمنال جديد واكتب `gh auth login`. الكود اللي فيه 8 حروف بيظهر في التيرمنال ده، مش في تطبيق الـ authenticator. |
| `ModuleNotFoundError: No module named 'paho'` / `'websockets'` / `'yaml'` | مكتبات البايثون مش متسطّبة في البايثون اللي بتشغّل بيه. شغّل الـ venv (`pi\.venv\Scripts\activate`) وبعدين `pip install -r requirements.txt -r simulator-3d\requirements.txt`. |
| الموقع بيقول إن الجهاز offline، أو الأمر بيقول "السيرفر مش متوصل بالأجهزة دلوقتي" | الـ broker مش شغال على 1884، أو البورتات مختلفة. شغّل `dev-start.ps1`: بيشغّل الناقص، وبيتأكد إن `MQTT_URL` في `server\.env` و`mqtt.port` في `config.sim.yaml` الاتنين 1884. خدمة Mosquitto اللي في ويندوز على 1883 ده broker تاني خالص. |
| `MQTT connect refused: Not authorized` | الـ device id أو الـ secret في `config.sim.yaml` مش زي `SEED_DEVICE_ID` / `SEED_DEVICE_SECRET` في `server\.env`. صلّحهم، وبعدين `dev-stop.ps1` و`dev-start.ps1` (باسوردات الـ broker بتتعمل من جديد مع كل تشغيل). |
| `EADDRINUSE` أو "address already in use" أو البورت مشغول | فيه نسخة تانية شغالة أصلًا. `dev-stop.ps1` بيقفل أي حاجة على 1884 و4000 و5173 و8090. ولو عايز تعرف مين ماسك البورت: `Get-NetTCPConnection -LocalPort 4000 -State Listen \| Select OwningProcess`. |
| `running scripts is disabled on this system` | شغّل السكريبتات كده: `powershell -ExecutionPolicy Bypass -File .\dev-start.ps1`. |
| `The 3D page is not built yet` | `cd pi\simulator-3d; npm install; npm run build` (الـ build مش في git). |
| السيرفر بيقف ويقول `Invalid environment configuration` | فيه قيمة ناقصة أو غلط في `server\.env`، والرسالة بتقولك اسمها. قارن بـ `server\.env.example`. |
| الاختبارات بتقول `TEST_DATABASE_URL must point to a database whose name ends with "_test"` | خلّي `TEST_DATABASE_URL` في `server\.env` داتابيز لوحدها اسمها بيخلص بـ `_test`. |

</div>
