# Cloudflare Pages Deployment

Book Keeper is a static Expo web app backed by Supabase. Cloudflare Pages can host the generated web files at very low cost.

## Build Settings

Connect the repository to Cloudflare and use these settings:

```text
Framework preset: None
Root directory: /
Build command: npm run app:install && npm run app:web:build
Build output directory: expo-app/dist
NODE_VERSION: 22
```

Use a **Pages project with Git integration**, which publishes the output folder automatically. The Workers build settings that require a deploy command are not for this setup. `app:install` uses the checked-in Expo lockfile so the Pages build uses the reviewed dependencies.

Set these Cloudflare build variables:

```text
EXPO_PUBLIC_SUPABASE_URL=https://mvcsvnhjuouuavilxkzj.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
```

These are build-time variables. If you add or change them after a deployment already ran, redeploy the app so Expo can bake the values into the static bundle.

Do not add OpenAI keys, Supabase service-role keys, or `SUPABASE_ACCESS_TOKEN` to Cloudflare. Those belong in Supabase secrets or local admin shells only.

## Routing

The app uses client-side routes such as `/auth/callback` and book detail URLs. Cloudflare Pages needs an SPA fallback.

This repo includes:

```text
expo-app/public/_redirects
expo-app/public/_headers
```

After `npm run app:web:build`, the root build script copies those files into `expo-app/dist`.

## Supabase Auth Configuration

After Cloudflare creates the production URL, update Supabase Dashboard > Authentication > URL Configuration.

Set Site URL:

```text
https://your-cloudflare-pages-domain.pages.dev
```

Add Redirect URLs:

```text
https://your-cloudflare-pages-domain.pages.dev
https://your-cloudflare-pages-domain.pages.dev/auth/callback
http://localhost:8081
http://localhost:8081/auth/callback
bookkeeper://auth/callback
```

If you add a custom domain later, add both the root URL and `/auth/callback` for that custom domain too.

For this personal deployment, confirm your existing GitHub account appears under **Authentication > Users**, then turn off **Allow new users to sign up** in hosted Supabase Auth. Existing users can still sign in. Keep redirects scoped to the production domain and any development URLs you actually use.

## GitHub OAuth App

In GitHub OAuth app settings:

```text
Homepage URL: https://your-cloudflare-pages-domain.pages.dev
Authorization callback URL: https://mvcsvnhjuouuavilxkzj.supabase.co/auth/v1/callback
```

The callback URL stays pointed at Supabase because Supabase handles the OAuth exchange.

## Supabase Release Order

Copy your existing account's **User UID** from **Authentication > Users** (not the GitHub user ID or Supabase project ID). Set `BOOK_KEEPER_OWNER_USER_ID` in **Edge Functions > Secrets**, alongside the existing `OPENAI_API_KEY` and `GOOGLE_BOOKS_API_KEY`. The owner ID is required: the functions deny requests if it is missing. Do not add it or server credentials to `EXPO_PUBLIC_*` variables.

Run these commands from the repository root using your linked Supabase project. Push the migration **before** deploying the new functions, since they deny requests if the quota check is unavailable:

```bash
npm run db:link
npm run db:push
npm run functions:deploy
```

The daily limits are 30 Ask AI requests, 30 enrichment requests, and 1,000 ISBN lookups, resetting at midnight UTC. The browser bulk import and trusted command-line importer share the ISBN budget. Deploy Cloudflare Pages after the Supabase smoke test (the existing app can call the updated functions while signed in as the configured owner).

## Smoke Test

After deployment, test:

- GitHub sign-in
- `/auth/callback` returns to the app instead of 404
- Library loads
- Book detail opens
- Edit metadata and save
- Change status to Reading/Read
- Assistant answers a simple question
- Assistant answers a follow-up in the same conversation
- Scan a physical book barcode (the long 978/979 EAN-13 barcode) and confirm the ISBN appears before testing metadata lookup
- Deny camera access and confirm manual ISBN entry still works
- A signed-out test session cannot read books or call the paid services. Run any two-account authorization checks in a test project.
- Insights loads metadata health and duplicate watch

## Troubleshooting

If deployment fails with:

```text
Could not detect a directory containing static files
```

Cloudflare is running the Worker deploy command instead of the Pages Direct Upload command. Use this exact deploy command:

```bash
npx wrangler pages deploy expo-app/dist --project-name book-keeper
```

Do not use `npx wrangler deploy` for this app unless the project is intentionally converted to Cloudflare Workers Static Assets with a Wrangler assets configuration.

If the deployed app says Supabase public environment variables are missing, confirm both `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` are configured for the same Cloudflare environment you deployed, usually Production, and trigger a new deployment.
