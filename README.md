# CurveAura

Outfit ideas from the clothes you already own. A user signs up, uploads one waist-up photo, their height and photos of their clothes; a vision model reads their colouring and tags each garment; then, for a chosen occasion, the app returns three ranked outfits built only from their wardrobe, each with reasons, a tip and an optional "See it on me" preview image.

The product spec is in [`PRD.md`](PRD.md).

## Setup

You need Node.js 20+ and three free accounts: Supabase, Google AI Studio and (for preview images) Hugging Face.

### 1. Supabase

1. Create a project at <https://supabase.com>.
2. Open **SQL Editor**, paste the whole of [`supabase/schema.sql`](supabase/schema.sql) and run it. It creates the tables, row-level security, the usage counter and the private `user-media` storage bucket.
3. **Authentication → URL Configuration**: set *Site URL* to `http://localhost:3000` and add `http://localhost:3000/auth/callback` to *Redirect URLs*. Add your production URL to both when you deploy.
4. **Authentication → Sign In / Providers**: keep *Confirm email* on. To offer Google sign-in, enable the Google provider and paste a Google OAuth client ID and secret (the page shows the callback URL to register with Google). Without this the Google button returns an error; email and password still work.

### 2. Environment

```bash
cp .env.example .env.local
```

Fill in `.env.local`:

| Variable | Where to get it |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project settings → API |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Same page: the publishable (or legacy `anon`) key |
| `SUPABASE_SECRET_KEY` | Same page: the secret (or legacy `service_role`) key. Server only, never expose it |
| `GEMINI_API_KEY` | <https://aistudio.google.com/apikey> |
| `GEMINI_MODEL` | Defaults to `gemini-flash-latest` |
| `HF_TOKEN` | <https://huggingface.co/settings/tokens> (read access). Needed in practice: without it the shared free GPUs allow only a few previews a day |
| `TRYON_PROVIDER` | Comma-separated, tried in order. Defaults to `fashn,leffa` (both dress tops and bottoms); `idm-vton` is tops only |
| `GROQ_*`, `OPENROUTER_*` | Optional fallbacks. Each needs both a key and a vision-capable model name |

### 3. Run

```bash
npm install
npm run dev      # http://localhost:3000
npm test         # outfit-rule unit tests
npm run build    # production build
```

## Screens

| Screen | What it does |
| --- | --- |
| Home | Occasion shortcuts, your colour palette as swatches, wardrobe breakdown and tips, most-worn items, latest outfit |
| Wardrobe | Upload (tap or drag and drop), auto-tagging, search, sort, category filter, wear counts, tag editing |
| Style me | Ask the AI stylist for three ranked outfits for an occasion |
| Mix | Build an outfit yourself with a live score (`src/lib/score.ts`, rule-based, no AI call), shuffle, "find my best pair", save |
| Outfit | Score ring, reasons, tip, like / dislike / save / worn, "See it on me" with a before/after slider |
| Saved | Saved outfits and history |

## How it works

| Step | Code | Notes |
| --- | --- | --- |
| Auth | `src/proxy.ts`, `src/components/auth.tsx`, `src/app/auth/callback` | Supabase Auth. The proxy refreshes the session and redirects signed-out visitors; every API route re-checks the user |
| Call 1: profile analysis | `analyzeProfilePhoto` in `src/lib/llm` | Runs once per photo. A rejected photo is never stored |
| Call 2: garment tagging | `tagGarment` | One request per garment; the browser sends a batch three at a time |
| Call 3: outfits | `recommendOutfits` + `src/lib/validate-outfits.ts` | Text only. The answer is checked against the wardrobe and the outfit rules; one corrective retry, then anything still invalid is dropped |
| Call 4: try-on | `src/lib/tryon` | Async job started with `after()`; the card polls `GET /api/tryon/:id` |
| Prompts | `src/lib/llm/prompts.ts` | The three stylist prompts from the PRD |

**Data access.** The browser never talks to the database. API routes identify the user from the session cookie, then read and write with the secret key, always filtered by that user's id. Row-level security allows owners to read their own rows and nobody to write from the client. Images sit in one private bucket under `<user id>/…` and are served through signed URLs that expire after an hour.

**Limits** (in `src/lib/constants.ts`): 100 garments per account, 10 per upload batch, 10 outfit requests and 3 try-on images per user per day. Only successful requests are counted.

## Known limits

- **Previews need a head-to-waist photo.** A close-up selfie has no torso to dress; the profile analysis flags it (`photo_framing: close_up`) and previews are switched off for that photo with a prompt to replace it.
- **Wardrobe photos are cleaned automatically.** Each upload is cut out of its background and centred on white (`src/lib/cutout.ts`, BiRefNet-lite, MIT licence). The model runs inside the server on the CPU, about 10 seconds a photo, and downloads once (about 225 MB) into `.model-cache/`. The original is kept and can be restored per item. Set `CLEAN_PHOTOS=off` to disable it, for example on serverless hosts whose size limits the model exceeds.
- **Whole-outfit previews need a full-length photo.** With a head-to-toe photo the preview renders the top and then the bottom (two model runs, about a minute). With a head-to-waist photo it renders the top only. Shoes, layers and accessories are never rendered.
- **Local try-on (no quota).** `TRYON_PROVIDER=local` sends previews to a FASHN VTON v1.5 server running on your own machine (set up in `~/curveaura-tryon`, started with its `start.sh`). On an M1 Pro it takes about 2.5 minutes per garment, so about 5 minutes for a whole outfit; set `TRYON_TIMEOUT_MINUTES=20` with it. It only works while that server is running on the same computer as the app.
- **Previews run on shared free GPUs** (FASHN VTON v1.5, then Leffa as a fallback; both permissively licensed). They are often busy and have small daily allowances even with a token. For real users, duplicate a Space to your own account and point `TRYON_SPACE_FASHN` at it, or move to a paid try-on API.
- **Free AI tiers have small daily quotas** and may use submitted content to improve their products. The consent screen says so. Move to paid tiers before a public launch.
- **HEIC photos** are converted in the browser, which only Safari can do. Other browsers ask for a JPEG or PNG.
- **Try-on jobs run after the response is sent**, so the host must keep the function alive (Vercel does, up to the route's `maxDuration` of 300 s; check your plan's limit).
- Not built yet (P1 in the PRD): background removal, weather auto-fill, avoiding recently worn outfits, full-length photo for whole-outfit previews.
