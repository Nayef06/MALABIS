# MALABIS

MALABIS is a full-stack wardrobe organizer and outfit builder. Users can upload and categorize clothing, save and favorite looks, and generate outfit combinations from the items in their closet.

## Features

- Session-based signup, login, logout, and profile management
- Wardrobe organization by clothing type and color
- Image uploads through Cloudinary, with optional background removal
- Favorite clothing and outfit filters
- Automatically arranged outfit previews shared by the creators and saved outfits
- Outfit generation by selected clothing types, locked items, and accessory count
- Responsive React interface for desktop and mobile
- Optional Redis caching for wardrobe and outfit reads

## Tech stack

- **Client:** React 18, React Router 6, Vite, CSS
- **API:** Node.js 20.9+, Express, Passport, express-session
- **Data:** MongoDB, Mongoose, optional Redis cache
- **Images:** Multer, Sharp, Cloudinary
- **Deployment:** Vercel configurations for separate client and server projects

## Project structure

```text
malabis/
|-- client/                 # React/Vite application
|   |-- public/             # Static assets, including images/default-clothing/
|   `-- src/
|       |-- components/     # Shared UI and outfit canvas
|       |-- pages/          # Application pages
|       |-- api.js          # Credentialed API client
|       |-- dataCache.js    # In-browser data cache
|       `-- App.jsx         # Client routes
|-- server/                 # Express API
|   |-- api/                # Vercel serverless entry points
|   |-- src/
|   |   |-- models/         # Mongoose models
|   |   |-- routes/         # API endpoints
|   |   |-- services/       # User data and cache operations
|   |   |-- strategies/     # Passport local strategy
|   |   `-- utils/          # Validation, Redis, and Cloudinary helpers
|   |-- test/               # API, utility, and client security tests
|   `-- test-support/       # In-memory API harness and shared fixtures
|-- compose.yaml            # Local MongoDB and Redis services
`-- README.md
```

## Local development

### Prerequisites

- Node.js 20.9 or newer
- npm
- MongoDB, either local or hosted
- Docker Desktop if you want to use the included MongoDB and Redis services
- A Cloudinary account only if you need clothing image uploads

### 1. Clone and install

```bash
git clone https://github.com/Nayef06/malabis.git
cd malabis

cd client
npm ci
cd ../server
npm ci
cd ..
```

### 2. Start local services

With Docker Desktop running, start MongoDB and Redis from the repository root:

```bash
docker compose up -d mongodb redis
```

MongoDB data and Redis data are persisted in the `mongodb_data` and `redis_data` Docker volumes. Redis is optional; if `REDIS_URL` is not set or Redis is unavailable, the API continues without caching.

### 3. Configure environment variables

Copy the checked-in examples:

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

On PowerShell:

```powershell
Copy-Item server/.env.example server/.env
Copy-Item client/.env.example client/.env
```

Server settings:

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `SESSION_SECRET` | Yes | Secret used to sign sessions |
| `COOKIE_SECRET` | No | Secret used by `cookie-parser` |
| `REDIS_URL` | No | Redis connection string; enables caching |
| `CACHE_TTL_SECONDS` | No | Cache TTL; defaults to 300 seconds |
| `CLOUDINARY_CLOUD_NAME` | For uploads | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | For uploads | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | For uploads | Cloudinary API secret |
| `CLIENT_ORIGINS` | No | Additional comma-separated CORS origins |
| `PORT` | No | API port; defaults to 3000 |
| `NODE_ENV` | No | Use `production` in production |

The server loads `server/.env.local` first and then fills missing values from `server/.env`. Both files are ignored by Git.

For local development, leave `VITE_API_BASE_URL` empty; Vite proxies `/api` requests to `http://localhost:3000`. In a production client build, set it to the public API origin when the API is hosted separately.

New accounts start with the 14 pieces in `client/public/images/default-clothing/`. The landing page uses the same pieces for its interactive preview. The client (`client/src/starterClothing.mjs`) and server (`server/src/utils/defaultClothing.mjs`) keep separate catalogs for independent deployment; backend tests verify they match the shipped assets. Starter image paths resolve on the client origin, so they also work with a separately hosted API.

### 4. Run the app

In one terminal:

```bash
cd server
npm run dev
```

In another terminal:

```bash
cd client
npm run dev
```

Open:

- Client: <http://localhost:5173>
- API: <http://localhost:3000>
- Health check: <http://localhost:3000/api/health>

The health endpoint returns MongoDB connectivity and Redis status. It responds with `503` when MongoDB is disconnected.

## Application routes

- `/` - Landing page
- `/login` - Login
- `/signup` - Account creation
- `/dashboard` - Wardrobe overview
- `/clothes` - Clothing management
- `/outfits` - Saved outfits and manual outfit builder
- `/generator` - Generated outfit combinations
- `/account` - Profile settings

## API overview

All wardrobe, outfit, generator, and profile endpoints require an authenticated session.

### Authentication

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/status`
- `POST /api/auth/update-profile`

### Clothing

- `GET /api/clothing`
- `GET /api/clothing/inventory`
- `POST /api/clothing`
- `POST /api/clothing/upload`
- `PATCH /api/clothing/:id/name` accepts a JSON `name` field and returns the updated item.
- `PATCH /api/clothing/:id/favorite`
- `DELETE /api/clothing/:id`

The add-piece picker accepts multiple photos and opens a separate popup for each piece's name, type, color, and cutout choice. Saving or canceling a piece advances to the next photo; canceling a piece does not upload it. Each saved piece sends one multipart request to `POST /api/clothing` with `image`, `name`, `type`, `color`, and optional `removeBackground`. A failed save keeps the current popup and its details available for retry. Metadata is validated before the image is uploaded. If saving the item or attaching it to the inventory fails, the server removes the image from Cloudinary; failed provider cleanup keeps the image ID tracked for account deletion to retry. JSON item creation with `imageLink` and the standalone `/api/clothing/upload` endpoint remain supported.

Uploads accept image MIME types. The browser automatically resizes and compresses photos larger than 4 MB before sending them; the API retains a 5 MiB input limit. Before converting to PNG for Cloudinary, the server applies EXIF orientation and fits the image within 1536 × 1536 without upscaling. This bounds the PNG size below Cloudinary's 10 MiB upload limit, even for high-resolution JPEGs that expand substantially during conversion. The encoded size is also checked before upload. The optional multipart field `removeBackground` controls Cloudinary background removal.

Cloudinary then trims fully transparent borders, centers the remaining image on a transparent square, and limits the square to 800 × 800 without upscaling. Output is PNG to preserve transparency. The same crop-and-pad steps apply to existing transparent uploads when background removal is disabled; opaque photo backgrounds are preserved.

### Outfits

- `GET /api/outfits`
- `POST /api/outfits`
- `PATCH /api/outfits/:id/name`
- `PATCH /api/outfits/:id/favorite`
- `DELETE /api/outfits/:id`

### Generator

- `POST /api/generator/generate`

The generator accepts selected clothing types, optional locked inventory item IDs, and an accessory count from 0 through 5.

## Scripts

Run these commands from the relevant package directory.

### Client (`client/`)

```bash
npm run dev       # Start the Vite development server
npm run build     # Create a production build in dist/
npm run preview   # Preview the production build
npm run lint      # Run ESLint
```

### Server (`server/`)

```bash
npm run dev            # Start the API with nodemon
npm start              # Start the API with Node.js
npm test               # Run API, utility, and client security tests serially
npm run test:coverage  # Run the same tests with coverage
```

Tests in `server/test/` are grouped by area. Shared fixtures and the in-memory
API harness live in `server/test-support/`; each API test starts with empty model
stores and request budgets. MongoDB, Redis, and Cloudinary are not required.
To run one area from `server/`, use `node --test test/auth.test.mjs` (or another
`*.test.mjs` file).

## Deployment

The repository includes separate Vercel configurations in `client/vercel.json` and `server/vercel.json`.

1. Create a Vercel project with `client` as its root directory. Configure `VITE_API_BASE_URL` if the API is on another origin.
2. Create a second Vercel project with `server` as its root directory.
3. Add the server environment variables in Vercel. Production requires `MONGODB_URI` and `SESSION_SECRET`; image uploads also require the three Cloudinary variables.
4. If the deployed client origin is not one of the server's built-in allowed origins, add it to `CLIENT_ORIGINS`.

## Security controls

Sessions expire 30 days after sign-in, including during continued use. Password changes require `currentPassword` together with the new `password`, revoke older sessions, and issue a new session to the current browser. `DELETE /api/auth/account` also requires a JSON body containing `currentPassword`. Display-name changes do not require the current password.

All state-changing API requests require `X-Malabis-Request: 1`. The shared client API helper sends this header for JSON and multipart requests. Browser origins must also match the CORS allowlist; localhost is allowed by default only outside production. Custom API clients must send the header too.

Authentication and upload limits use shared MongoDB counters with a TTL index in the `requestbudgets` collection. The database user must be able to create that collection and its expiry index. Protected operations return `503` if counter storage is unavailable, and exhausted budgets return `429` with `Retry-After`.

| Operation | Budget |
| --- | --- |
| Login | 10 attempts per account and IP, and 100 per IP, per 15 minutes |
| Signup | 20 attempts per IP per hour |
| Profile changes and account deletion | 10 attempts per account per 15 minutes |
| Clothing creation and uploads | 60 attempts per account and 200 per IP per hour |
| Outfit creation | 100 attempts per account per hour |

Accounts can hold up to 500 clothing records, 250 outfits, and 1,000 tracked uploaded images. Upload reservations prevent concurrent requests from exceeding the image limit; abandoned reservations expire after 10 minutes. Multipart forms accept one image and bounded metadata fields, and decoded images are limited to 50 million pixels. Inventory and outfit reads are bounded to the corresponding account limits, including for older accounts above those limits. These limits are defined in the existing server helpers and route files.

Private browser caches stay in memory and require server identity verification before reuse. Legacy private session-storage entries are removed. A local-storage notification containing no account records coordinates sign-in changes between tabs. Failed logout requests show an error so users can retry.

Vercel frontend response headers enforce CSP, framing restrictions, MIME sniffing protection, and a referrer policy; the API sets its own response headers. If the production API origin changes from `https://api.malabis.io`, update `connect-src` in `client/vercel.json` along with `VITE_API_BASE_URL`. Docker database ports bind to loopback for local development.

For this security update, deploy the client first and then the API. Existing sessions use an older format and will require sign-in again after the API deploys. Users with an older client tab must refresh to receive the required write header. No package installation or data migration is required for this update; MongoDB initializes the counter collection and index on server startup. The implementation and validation status are recorded in [SECURITY_AUDIT.md](SECURITY_AUDIT.md).
