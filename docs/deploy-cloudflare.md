# Deploying Courtroom Gambit to Cloudflare

The game is a static single-page app (Vite + React). Its backend is Supabase, so Cloudflare only serves files.
It runs as its own Worker named `courtroom-gambit` (see `wrangler.jsonc`) and shares nothing with other projects.

## One-time setup (Cloudflare dashboard)
1. Workers & Pages -> Create -> Import a repository -> `joevics5/courtroom-quest`. Production branch: `main`.
2. Project name: `courtroom-gambit`.
3. Build command: `npm run build`. Deploy command: `npx wrangler deploy`.
4. Build variables: `VITE_SITE_URL` = the final address (`https://www.courtroomgambit.app`;
   both custom domains are listed in `wrangler.jsonc`, which is the source of truth) and `NODE_VERSION` = `22`.
   `VITE_SITE_URL` fills the share-preview tags; it is only filled in automatically on Vercel.
5. Optional: Settings -> Domains -> add a custom domain.

## After the first deploy
- Supabase -> Authentication -> URL Configuration: add the new address to the Site URL / Redirect URLs.
- Supabase edge-function secret `ALLOWED_ORIGINS`: add the new address if you have set that secret (it is optional; unset allows any origin).
- Paystack: make sure the checkout return address points to the new address.

`vercel.json` can stay until you switch over; Cloudflare ignores it and Vercel ignores `wrangler.jsonc` and `public/_headers`.
