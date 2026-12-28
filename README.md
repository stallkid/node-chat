# Node Chat

## Deploy on Cloudflare Workers Free

The site is served from `public/`. A Cloudflare Worker routes chat WebSockets to
one SQLite-backed Durable Object per room, so messages are shared in real time
without an external database or polling service.

1. Install Node.js 22.19 or newer and run `npm ci`.
2. Authenticate Wrangler with `npx wrangler login`.
3. Run `npm run dev` to test locally with the Workers runtime.
4. Run `npm run deploy` to publish the static assets and Worker.

The first deployment creates the SQLite-backed `ChatRoom` Durable Object
namespace from the migration in `wrangler.jsonc`. The Worker can also be opened
on its `workers.dev` address; no custom domain is required.

The free plan has daily limits for Worker and Durable Object requests and
storage operations. Static asset requests are free and unlimited. See the
[Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/)
and [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
pages for current quotas.

## Run the legacy local server

`npm start` runs the existing Express and Socket.IO server for local
development. Deploy the Worker version with Wrangler instead.
