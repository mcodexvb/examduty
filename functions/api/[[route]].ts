// Cloudflare Pages Function: every /api/* request goes to the API in worker/index.ts.
// (Pages serves the static pages in out/ by itself.)
import worker, { type Env } from '../../worker/index';

export const onRequest: PagesFunction<Env> = ctx => worker.fetch(ctx.request, ctx.env);
