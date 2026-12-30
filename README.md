# MALABIS

MALABIS is a full-stack wardrobe organizer and outfit builder. Users can upload and categorize clothing, save and favorite looks, and generate outfit combinations from the items in their closet.

## Features

- Session-based signup, login, logout, and profile management
- Closet grouped by clothing type, with a color label for each piece
- Image uploads through Cloudinary, with optional background removal
- Favorite clothing and outfit filters
- Manual outfit builder with automatically arranged previews
- Saved outfit renaming and PNG export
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
|   |-- api/                # Vercel handler and Express route registration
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

During development, the client sends requests to `/api` and Vite proxies them to `http://localhost:3000`. If you change the server's local `PORT`, update the proxy target in `client/vite.config.js` too. Production builds use `VITE_API_BASE_URL` when the API is hosted on a separate origin.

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
- `/terms`, `/privacy`, and `/cookies` - Public policy pages (`/cookie-policy` redirects to `/cookies`)
- `/cookie-settings` - Cookie preferences
- `/dashboard` - Wardrobe overview
- `/clothes` - Clothing management
- `/outfits` - Saved outfits and manual outfit builder
- `/generator` - Generated outfit combinations
- `/account` - Profile settings

## API overview

`GET /api/health`, signup, and login are public. All other endpoints below require a session cookie. Send `X-Malabis-Request: 1` on every write, including login and signup.

### Authentication

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/status` returns the verified profile. Pass `?include=inventory` or `?include=outfits` to fetch the first collection with it.
- `POST /api/auth/update-profile`
- `DELETE /api/auth/account` requires the `currentPassword` field in the JSON body and returns `204` on success.

### Clothing

- `GET /api/clothing` returns the user's pieces in the `inventory` array.
- `GET /api/clothing/inventory` returns the same pieces in the `items` array.
- `POST /api/clothing`
- `POST /api/clothing/upload`
- `PATCH /api/clothing/:id/name` accepts a JSON `name` field and returns the updated item.
- `PATCH /api/clothing/:id/favorite`
- `DELETE /api/clothing/:id`
- `DELETE /api/clothing` accepts a JSON `itemIds` array of 1–500 IDs and returns `removedIds`. Only pieces in the signed-in user's closet are removed. The API returns 403 if none match.

The add-piece picker accepts multiple photos and opens a separate popup for each piece's name, type, color, and cutout choice. Saving or canceling a piece advances to the next photo; canceling a piece does not upload it. Each saved piece sends one multipart request to `POST /api/clothing` with `image`, `name`, `type`, `color`, and optional `removeBackground`. A failed save keeps the current popup and its details available for retry. Metadata is validated before the image is uploaded. If saving the item or attaching it to the inventory fails, the server removes the image from Cloudinary; failed provider cleanup keeps the image ID tracked for account deletion to retry. JSON item creation with `imageLink` and the standalone `/api/clothing/upload` endpoint remain supported.

Uploads accept image MIME types. The browser automatically resizes and compresses photos larger than 4 MB before sending them; the API retains a 5 MiB input limit. Before converting to PNG for Cloudinary, the server applies EXIF orientation and fits the image within 1536 × 1536 without upscaling. This bounds the PNG size below Cloudinary's 10 MiB upload limit, even for high-resolution JPEGs that expand substantially during conversion. The encoded size is also checked before upload. The optional multipart field `removeBackground` controls Cloudinary background removal.

Cloudinary then trims fully transparent borders, centers the remaining image on a transparent square, and limits the square to 800 × 800 without upscaling. Output is PNG to preserve transparency. The same crop-and-pad steps apply to existing transparent uploads when background removal is disabled; opaque photo backgrounds are preserved.

### Outfits

- `GET /api/outfits` returns the user's saved outfits with their clothing items populated.
- `POST /api/outfits` takes a `name` and a `clothingItems` array of 1–20 distinct IDs from the user's inventory.
- `PATCH /api/outfits/:id/name`
- `PATCH /api/outfits/:id/favorite`
- `DELETE /api/outfits/:id`

### Generator

- `POST /api/generator/generate`

Send a JSON object with a `selectedTypes` array containing up to five entries from `hat`, `jacket`, `shirt`, `pants`, and `shoes`. Use an empty array for accessories alone. The optional `lockedItems` array takes up to 20 inventory item IDs. The optional `excludedItems` array takes up to 500 item IDs and takes precedence over locks. The browser remembers exclusions per account and sends them with each generation request. Set `accessoryCount` to request 0–5 accessories (default 0).

The response contains `outfit`, `missingTypes`, and `success`. The generator picks one available piece per selected type and honors matching locks first. If a selected type is unavailable, it appears in `missingTypes`. For example, if you request three accessories and own two, the outfit includes both and `missingTypes` includes `"accessory"`. A partial outfit has `success: true`. An empty outfit has `success: false`.

## Scripts

Run these commands from the relevant package directory.

### Client (`client/`)

```bash
npm run dev       # Start the Vite development server
npm run build     # Create a production build in dist/
npm run preview   # Preview the production build
npm run lint      # Run ESLint
npm run benchmark # Measure the production build in local Chrome
npm run test:navigation # Verify tab state and session clearing after a build
npm run test:skeletons  # Check loading states with delayed pages and session responses
```

### Server (`server/`)

```bash
npm run dev            # Start the API with nodemon
npm start              # Start the API with Node.js
npm test               # Run API, utility, and client security tests serially
npm run test:coverage  # Run the same tests with coverage
npm run benchmark      # Measure the API with local MongoDB and Redis
```

Tests in `server/test/` are grouped by area. Shared fixtures and the in-memory
API harness live in `server/test-support/`; each API test starts with empty model
stores and request budgets. MongoDB, Redis, and Cloudinary are not required.
To run one area from `server/`, use `node --test test/auth.test.mjs` (or another
`*.test.mjs` file).

See [performance measurements](PERFORMANCE.md) for the test conditions and comparison commands.

## Deployment

The repository includes separate Vercel configurations in `client/vercel.json` and `server/vercel.json`.

Deploy the API before the client to enable batch removal. The client build renders the public homepage into `dist/index.html` and uses `dist/app.html` for other routes. Vite generates WebP previews for the starter catalog during development and builds. Original PNGs remain available for exports.

1. Create a Vercel project with `client` as its root directory and a second project with `server` as its root.
2. Use HTTPS addresses on the same site, such as `https://malabis.io` and `https://api.malabis.io`, so the browser sends the API's `Secure`, `SameSite=Lax` session cookie.
3. Set `VITE_API_BASE_URL` to the public API origin for the client build. If that origin differs from `https://api.malabis.io`, also update `connect-src` in `client/vercel.json`.
4. On the server, set `MONGODB_URI` and `SESSION_SECRET`. For image uploads, set the three Cloudinary variables. Add any custom client origin to `CLIENT_ORIGINS`.

## Security controls

Sessions expire 30 days after sign-in, including during continued use. Password changes require `currentPassword` together with the new `password`, revoke older sessions, and issue a new session to the current browser. Display-name changes require only the new `displayName`.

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

The wardrobe verifies the account on entry and rechecks it when the browser tab becomes visible again. Closet, Create, and Outfits share an in-memory cache and preserve their views during navigation. Account forms unmount on exit. Logout, unauthorized responses and cross-tab sign-in changes clear the private views. The cross-tab notification contains no account records. Failed logout requests show an error so users can retry.

Vercel frontend response headers enforce CSP, framing restrictions, MIME sniffing protection, and a referrer policy. The API sets its own response headers. Docker database ports bind to loopback for local development.
