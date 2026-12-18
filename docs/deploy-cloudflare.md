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

## The bare address redirects to www
`courtroomgambit.app` sends every visitor to `https://www.courtroomgambit.app` (a permanent 308, path and query kept).
This is a small Worker in `worker/index.ts` (logic in `worker/redirect.ts`, tests in `src/worker.test.ts`), wired up in
`wrangler.jsonc`: `main`, the `ASSETS` binding and `run_worker_first`. A `_redirects` file can't do it because it can't
match on the host name. www is never redirected, so there is no loop. The static folders `/assets`, `/fonts` and
`/images` skip the Worker. Keep the two host names in `worker/redirect.ts` in step with `routes`.
To check after a deploy: `curl -sI "https://courtroomgambit.app/x?a=1"` should show `308` and
`location: https://www.courtroomgambit.app/x?a=1`.

## After the first deploy
- Supabase -> Authentication -> URL Configuration: add the new address to the Site URL / Redirect URLs.
- Supabase edge-function secret `ALLOWED_ORIGINS`: add the new address if you have set that secret (it is optional; unset allows any origin).
- Paystack: make sure the checkout return address points to the new address.

`vercel.json` can stay until you switch over; Cloudflare ignores it and Vercel ignores `wrangler.jsonc` and `public/_headers`.

## Case links with a side (for the blog and campaigns)
`https://www.courtroomgambit.app/case/<case id>` opens a case's public page. Add a side to send the player straight in:

- `...?side=prosecute` plays the prosecution
- `...?side=defend` plays the defense

The page's button then reads "PLAY AS PROSECUTION / DEFENSE". After the guest or sign-up choice the player lands in the
investigation on that side (no side-picking screen). Anything else after `side=` is ignored and the normal page shows.
Case ids are on the case page link ("Share this case" in the app) or in the `cases` table.
