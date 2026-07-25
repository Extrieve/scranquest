# ScranQuest hosting decision

Checked against official pricing and limits on July 24, 2026.

## Recommendation: managed Cloudflare storage and compute

Use one Cloudflare-compatible deployment for the React site and API, D1 for the
relational journal, R2 for private photos, and a private identity gate for
invited users.

The primary deployment is managed through the repository's
`.openai/hosting.json`. It provisions the D1 and R2 bindings and forwards a
verified user identity to the Worker. A direct deployment to a personal
Cloudflare account remains available through `wrangler.jsonc`.

At ScranQuest's expected personal/friends usage this should remain at **$0 per
month**:

- Static asset requests are free and unlimited. The Workers free allowance is
  100,000 dynamic requests per day.
- D1 includes 5 million rows read per day, 100,000 rows written per day, and
  5 GB of storage.
- R2 includes 10 GB-month of storage, 1 million write-class operations, and
  10 million read-class operations per month, with no egress charge.
- Cloudflare Zero Trust Access is free for up to 50 users.

This stack has no always-on server and no database sleep after a quiet week.
For a direct Cloudflare deployment, Access can use email one-time codes or
another configured identity provider. Each authenticated user owns separate
quests, experiences, and photos under either deployment path.

Official references:

- <https://developers.cloudflare.com/workers/platform/pricing/>
- <https://developers.cloudflare.com/d1/platform/pricing/>
- <https://developers.cloudflare.com/r2/pricing/>
- <https://www.cloudflare.com/plans/zero-trust-services/>
- <https://developers.cloudflare.com/cloudflare-one/access-controls/applications/choose-application-type/>

## Other options considered

### GitHub Pages

**Frontend cost:** $0.

It can host the compiled React files, supports custom domains, and has a soft
100 GB monthly bandwidth limit. On GitHub Free, Pages is available for public
repositories; private-repository Pages requires a paid GitHub plan.

It cannot provide the database, API, private photo storage, or per-user
authorization. Those would still need another host, and Access authentication
is simplest when the UI and API share one Cloudflare origin. GitHub Pages is
therefore a useful static fallback, not the recommended complete architecture.

- <https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits>
- <https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages>

### Vercel

**Frontend cost for this project:** likely $0.

Vercel Hobby is free for personal, non-commercial projects, so the current app
would not itself require a paid plan. The concern is the boundary: commercial
use belongs on Pro and usage can become pay-as-you-go. It would also still need
a separate database and photo store.

- <https://vercel.com/pricing>

### Supabase

**Backend cost:** $0 initially; $25/month for Pro.

The free tier is generous—500 MB database, 1 GB file storage, and 50,000 monthly
active users—but a low-activity project can pause after one week. A travel app
may sit unused and then be needed immediately, so that pause behavior is a poor
fit. Pro removes pausing but establishes a $25 monthly floor.

- <https://supabase.com/pricing>
- <https://supabase.com/docs/guides/platform/free-project-pausing>

### AWS

**Likely hobby cost:** $0 to roughly $1/month, depending on account eligibility,
traffic, storage, and DNS.

AWS can host this with CloudFront/S3 or Amplify, Cognito, DynamoDB, and S3.
CloudFront now has a $0 flat-rate tier, Cognito includes 10,000 direct/social
monthly active users indefinitely, and DynamoDB includes 25 GB in its free
tier. This is financially competitive and does not sleep.

The tradeoff is operational complexity: several services, IAM policies,
cross-service authorization, deployment credentials, monitoring, and more
ways to incur a small variable bill. It is sensible if learning or standardizing
on AWS is a goal; it is unnecessary overhead for ScranQuest today.

- <https://aws.amazon.com/cloudfront/pricing/>
- <https://aws.amazon.com/cognito/pricing/>
- <https://aws.amazon.com/dynamodb/pricing/>
- <https://docs.aws.amazon.com/amplify/latest/userguide/welcome.html>

## Direct Cloudflare deployment checklist

1. Install Node.js 20 or newer and run `pnpm install`.
2. Sign in with `pnpm exec wrangler login`.
3. Create the database with `pnpm exec wrangler d1 create scranquest`.
4. Put the returned database ID in `wrangler.jsonc`.
5. Create photo storage with
   `pnpm exec wrangler r2 bucket create scranquest-photos`.
6. Copy `.dev.vars.example` to `.dev.vars` for local development.
7. Apply the hosted schema with `pnpm db:migrate:remote`.
8. Run `pnpm deploy`.
9. In Cloudflare Zero Trust, create an Access application for the Worker,
   allow the desired email addresses, and copy its team domain and audience
   values into the Worker's environment settings.
10. Deploy again, verify two different invited users see separate histories,
    then attach a custom domain if desired.

Do not directly deploy with the `REPLACE_WITH_...` values in `wrangler.jsonc`.
Direct production API requests deliberately fail closed until Access is
configured.
