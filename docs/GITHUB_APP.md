# GitHub App integration

tobIAs uses a GitHub App installation so people can grant access to all repositories or only selected repositories. The desktop application never contains the GitHub App private key. A small broker holds that key, validates installations, and issues one-hour installation tokens.

## Register the GitHub App

Create a public GitHub App with:

- Setup URL: `https://YOUR-BROKER/v1/github/callback`
- Redirect on update: enabled
- Repository permission `Contents`: Read-only
- Repository permission `Metadata`: Read-only
- Webhooks: inactive unless a deployment needs them later

Generate a private key. Store it only in the broker deployment.

## Run the broker

Set these variables in the broker environment:

```text
TOBIAS_GITHUB_APP_ID=123456
TOBIAS_GITHUB_APP_SLUG=tobias-showcase
TOBIAS_GITHUB_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n..."
TOBIAS_GITHUB_BROKER_DATA=/var/lib/tobias-github
PORT=8787
```

Run `corepack pnpm github:broker`. The data directory must use persistent storage. It contains only hashed connection secrets and GitHub installation IDs, never repository contents or GitHub installation tokens.

Expose the broker through HTTPS and set `TOBIAS_GITHUB_BROKER_URL=https://YOUR-BROKER` when building or running Studio. The GitHub App Setup URL and this URL must refer to the same broker deployment.

## Connection flow

1. Studio creates a PKCE verifier locally and asks the broker for an installation URL.
2. GitHub displays its official installation screen and repository selector.
3. GitHub redirects to the broker Setup URL.
4. The broker validates the installation and redirects to the loopback callback with a one-time code.
5. Studio exchanges that code using the local PKCE verifier and stores the resulting revocable connection secret in the operating-system credential vault.
6. Repository listing and cloning use short-lived GitHub installation tokens.

Disconnecting removes both the local secret and its broker session. The GitHub installation itself can be removed from GitHub account settings.
