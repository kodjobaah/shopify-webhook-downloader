# Shopify Webhook Payload Downloader

Scrapes the [Shopify webhook reference documentation](https://shopify.dev/docs/api/webhooks/latest?reference=toml) and saves a sample payload for every webhook topic under `shopify-webhook-payloads/`, organised by resource then event name, for example:

```text
shopify-webhook-payloads/orders/create.json
shopify-webhook-payloads/carts/update.json
```

This is a developer tooling project. It is not a runtime service and is not consumed as a dependency by any Moda Interact application. It exists so contributors can check the exact shape of a Shopify webhook payload when implementing or testing webhook handlers elsewhere in the platform.

## Usage

Install dependencies:

```bash
npm install
```

Run the downloader:

```bash
node download-webhook-payloads.mjs
```

Set `HEADLESS=false` to watch the browser while it scrapes:

```bash
HEADLESS=false node download-webhook-payloads.mjs
```

Payloads are written to `shopify-webhook-payloads/<resource>/<event>.json`, overwriting any existing files for that run.
