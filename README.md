
<<<<<<< HEAD
A small, self-hosted browser shell powered by Scramjet, with a Wisp WebSocket tunnel.

The home screen includes standalone Games and Movies catalogs. Games use the Truffled library catalog; Movies includes movies, TV, and anime listings. Both pages are served locally by Orbit and open from the header buttons.

## Run locally

Requires Node.js 22.13 or newer.

```sh
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000). Service workers require localhost or HTTPS. For a public deployment, put the app behind HTTPS and a reverse proxy that forwards WebSocket upgrades to `/wisp/`.

## Admin dashboard

Open **Admin** from Orbit (or visit `/admin.html`). The first password must be set from the server itself at localhost and must be at least 12 characters. Orbit stores only a salted password hash in the ignored `data/` directory. Admin sessions use an HttpOnly cookie and expire after 12 hours; restarting the server signs sessions out.

For HTTPS behind a trusted reverse proxy, start Orbit with `ORBIT_TRUST_PROXY=1`. Only enable this when the proxy overwrites forwarded headers and the app port is not directly exposed; admin login and password changes require HTTPS for non-local devices.

## Notes

- The server provides Scramjet's browser bundles, cross-origin isolation headers, static UI, and Wisp endpoint.
- `PORT` can be set to change the listening port.
- Scramjet compatibility varies by site; some websites may block embedding or require additional browser features.
- Scramjet and its related packages are distributed under their respective licenses. Review those terms before redistributing a hosted instance.

## Shared Wisp providers with Supabase (optional)

By default, Orbit stores its shared Wisp provider list in `data/wisp-servers.json`. To keep the list in Supabase instead:

1. Create a Supabase project and run [`supabase/wisp-providers.sql`](supabase/wisp-providers.sql) in its SQL Editor.
2. Copy `.env.example` to `.env` and set `SUPABASE_URL` and `SUPABASE_SECRET_KEY` from the Supabase project settings.
3. Restart Orbit with `npm start`.

When Supabase is configured, the password-protected Orbit admin dashboard reads and updates the shared provider list in Supabase. On first connection, if Supabase has no providers but Orbit has a saved local list, Orbit seeds Supabase from that list. Users still choose their active provider in Orbit Settings, and that selection stays in their own browser. If the Supabase variables are not set, Orbit continues to use the local JSON file.

The Supabase secret key is used only by the Orbit server and bypasses Row Level Security. Keep it in the server's environment or ignored `.env` file; never put it in browser code or commit it to source control. Do not send the secret key in chat.


## JavaScript pages and SVG launcher

The public page routes (`index.html`, `games.html`, `movies.html`, `admin.html`, and `admin-login.html`) are small JavaScript loader shells. Their page documents are stored in `public/js/pages/` and written by JavaScript at runtime. `public/orbit.svg` is the launcher served by Orbit; the repository-root `orbit.svg` is the jsDelivr entry point. Both launchers open the deployed backend at `https://srdf.onrender.com/`, where the API, session cookies, Scramjet assets, service worker, and Wisp WebSocket share one origin.

A CDN link for this repository, after pushing the changes to `main`:

```text
https://cdn.jsdelivr.net/gh/sotaita7-png/qwearsdtyfugihojkp@main/orbit.svg
```
=======
>>>>>>> 76118cd6c416af35d8a9294c833c15150898b554
