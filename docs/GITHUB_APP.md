# GitHub App integration

tobIAs uses a GitHub App installation so people can grant access to all repositories or only selected repositories. The desktop application never contains the GitHub App private key. A Cloudflare Worker holds that key as an encrypted secret, validates installations, and issues one-hour installation tokens. D1 stores only hashed connection secrets and installation IDs.

## Registered application

- App ID: `6187729`
- Slug: `tobias-showcase-directoir`
- Repository permission `Contents`: Read-only
- Repository permission `Metadata`: Read-only
- Webhooks: inactive

The GitHub App Setup URL must be `https://YOUR-WORKER.workers.dev/v1/github/callback`, with **Redirect on update** enabled.

## Deploy to Cloudflare

1. Authenticate Wrangler with `corepack pnpm exec wrangler login`.
2. Create D1 with `corepack pnpm exec wrangler d1 create tobias-github-broker`.
3. Copy the returned database ID into `apps/github-broker-worker/wrangler.jsonc`.
4. Apply the schema with `corepack pnpm cloudflare:migrate`.
5. Generate a GitHub App private key and upload it without printing it using `corepack pnpm cloudflare:key -- "C:\\path\\to\\downloaded.pem"`.
6. Deploy with `corepack pnpm cloudflare:deploy`.
7. Copy the resulting `workers.dev` URL into the GitHub App Setup URL and append `/v1/github/callback`.
8. Set `TOBIAS_GITHUB_BROKER_URL` to the Worker base URL when running or packaging Studio.

The downloaded GitHub PEM is converted to PKCS#8 in memory before Wrangler uploads it. Neither form is committed or copied into project files. Delete the downloaded PEM after confirming the Worker deployment.

## Connection flow

1. Studio creates a PKCE verifier locally and asks the Worker for an installation URL.
2. GitHub displays its official installation screen and repository selector.
3. GitHub redirects to the Worker.
4. The Worker validates the installation and redirects to the loopback callback with a one-time code.
5. Studio exchanges that code using the local PKCE verifier and stores the resulting revocable connection secret in the operating-system credential vault.
6. Repository listing and cloning use short-lived GitHub installation tokens.

Disconnecting removes both the local secret and its D1 session. The GitHub installation itself can be removed from GitHub account settings.
