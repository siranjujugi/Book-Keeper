# Supabase Setup

Project URL:

```text
https://mvcsvnhjuouuavilxkzj.supabase.co
```

## Apply Schema

Install and authenticate the Supabase CLI, link this project, then run:

```bash
npm install
npx supabase login
npm run db:link
npm run db:push
```

Non-interactive environments can use:

```bash
export SUPABASE_ACCESS_TOKEN=your-supabase-access-token
npm run db:link
npm run db:push
```

## Required Secrets

The Expo app needs the public Supabase anon/publishable key in `expo-app/.env`:

```bash
EXPO_PUBLIC_SUPABASE_URL=https://mvcsvnhjuouuavilxkzj.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-or-publishable-key
```

Do not put `SUPABASE_ACCESS_TOKEN`, service-role keys, OpenAI keys, or Google API keys in `expo-app/.env`.

The Edge Functions only accept the configured library owner. Set `BOOK_KEEPER_OWNER_USER_ID` to your existing account's UID from **Authentication > Users**, and apply the quota migration before deploying:

```bash
npx supabase secrets set BOOK_KEEPER_OWNER_USER_ID=your-supabase-auth-user-uid
npx supabase secrets set OPENAI_API_KEY=your-openai-key
npx supabase secrets set GOOGLE_BOOKS_API_KEY=your-google-books-api-key
npm run db:push
npm run functions:deploy
```

Do not put these values in Expo or Cloudflare. If `GOOGLE_BOOKS_API_KEY` is missing, the function still attempts a Google Books lookup without a provider key, but quota behavior is less predictable.
