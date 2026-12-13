# Forkcast · Find the right upgrade

Forkcast tests upgrade paths on isolated copies of a working store. It recommends a change for review only when the store still works and the plugins you need stay active. If no path qualifies, it tells you to wait. **The original stays untouched.**

[60-second demo (MP4)](https://raw.githubusercontent.com/skybaku/forkcast/main/submission/Forkcast.mp4) · [Download the interactive demo and source](https://github.com/skybaku/forkcast/archive/refs/heads/main.zip) · [Run evidence](cases/woopayments/recorded/evidence.json) · [Archil Holiday Hackathon](https://archil.com/holiday-hackathon)

## Try the demo in a browser

1. Extract the ZIP and open `demo/Forkcast-Upgrade-EN.html`. The replay works offline without an account, an API key or Node.js.
2. Choose **Find upgrade paths**, then **View parallel checks**. Inspect each trial to see what passed and what broke.
3. Open **View decision** and compare the two carts. Select **What about 12:00?** to see why the answer changed that afternoon. You can export either decision.

The replay uses a recorded [Archil](https://archil.com) run. The [case guide](cases/woopayments/README.md) explains how to run a new experiment with Archil credits.

The [submission folder](submission/) includes the video, English captions, thumbnail and publishing instructions.

## Can this store upgrade and keep PayPal?

We reproduced [a real WooPayments conflict](https://github.com/Automattic/woocommerce-payments/issues/9195) with the official July 2024 packages and WooCommerce sample data. The starting store ran WooPayments 7.9.2. Its owner wanted an 8.0.x release with PayPal Payments still active.

Forkcast discovered the available releases and used `base.fork()` to run three trials in parallel on Archil. Each copy started with the same files and database. Each had to pass the same five checks covering the shop, product page, catalog price, add-to-cart response and cart contents.

![One original store branches into three Archil trials. Only the upgrade to 8.0.1 passes all five checks with PayPal still active.](cases/woopayments/visuals/Paths-EN.png)

| Trial | PayPal | Checks | Decision |
| --- | --- | --- | --- |
| [A · 8.0.0](cases/woopayments/recorded/f1.png) | On | 0/5 | All five requests returned HTTP 500. |
| [B · 8.0.0](cases/woopayments/recorded/f2.png) | Off | 5/5 | Diagnostic control only. Disabling PayPal breaks the owner's requirement. |
| [C · 8.0.1](cases/woopayments/recorded/f3-cart.png) | On | 5/5 | **Propose 7.9.2 → 8.0.1 for review.** The cart still holds one $18 beanie. |

**Why the time matters.** At [12:00 UTC on July 31](cases/woopayments/recorded/decision-early.json), the only available 8.0.x release was 8.0.0. Forkcast advised waiting. The [8.0.1 release](https://github.com/Automattic/woocommerce-payments/releases/tag/8.0.1) shipped at 16:51 UTC and qualified by [17:00 UTC](cases/woopayments/recorded/decision-latest.json). Both views use the same run filtered by release time.

The [original store](cases/woopayments/recorded/source-cart.png) stayed on 7.9.2 and passed all five checks again. The prototype stops at the cart. We did not import a merchant site, test checkout or payments, or deploy an upgrade. These historical versions are obsolete.

## Verify the result

Use Node.js 24.22 or later in the Node 24 line. The following commands use the checked-in evidence and need no network, credentials or package installation.

```sh
npm test
npm run woo:decide -- --as-of 2024-07-31T12:00:00Z
npm run woo:decide
npm run woo:replay -- --out demo
```

The [planner](cases/woopayments/planner.mjs) filters candidate releases and ranks measured outcomes. The [runner](cases/woopayments/live.mjs) creates the sandbox, forks it and cleans up. The [verifier](cases/woopayments/verify.mjs) checks the inputs, fingerprints and screenshots before recomputing the decisions.

## License

[MIT](LICENSE) for Forkcast code. Upstream projects and sample assets retain their own licenses.
