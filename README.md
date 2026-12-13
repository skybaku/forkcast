# Forkcast · Can we upgrade WooPayments and keep PayPal?

[Recorded run](cases/woopayments/recorded/evidence.json) · [Public incident #9195](https://github.com/Automattic/woocommerce-payments/issues/9195) · [Archil Holiday Hackathon](https://archil.com/holiday-hackathon)

A store works on WooPayments 7.9.2. Its owner wants to move to the 8.0 series, keep PayPal Payments active and let shoppers browse and add items to their cart. **Which direct upgrade meets all three goals?**

Forkcast finds candidate releases, tries each on a separate [Archil](https://archil.com) sandbox fork and returns a plan for review. It can also advise waiting. A plan never changes a live store.

![Three parallel trials from 7.9.2. Only the direct upgrade to 8.0.1 passed all five checks with PayPal active.](cases/woopayments/visuals/Paths-EN.png)

## The answer changed during July 31, 2024

- **12:00 UTC · Stay on 7.9.2.** [8.0.0](https://github.com/Automattic/woocommerce-payments/releases/tag/8.0.0) was published at 11:45 UTC. With PayPal active, every request returned HTTP 500. With PayPal disabled, all five checks passed, but the store lost a required plugin. [Inspect the noon decision](cases/woopayments/recorded/decision-early.json).
- **17:00 UTC · Review the direct upgrade from 7.9.2 to 8.0.1.** [8.0.1](https://github.com/Automattic/woocommerce-payments/releases/tag/8.0.1) appeared at 16:51 UTC. It passed the same five checks with PayPal Payments 2.8.2 and WooCommerce 9.1.4 still enabled. Only WooPayments would change. [Inspect the proposed change](cases/woopayments/recorded/decision-latest.json).

Both views filter the same Archil recording by the time the official packages became available. The 12:00 view excludes 8.0.1. This is a historical reproduction. Do not use the 2024 releases as upgrade advice for a current store.

## Try the recorded case locally

Use Node.js 24.22 or later in the Node 24 line. Run these commands from the repository root. No credentials, network or package installation are needed for the replay.

```sh
npm run woo:check
npm run woo:replay
```

Open `Forkcast-Upgrade-EN.html` in a browser. Start at **Current store**, follow **Paths** and **Validation**, then compare carts and export the **Decision**. Select **12:00** to see what was available earlier. The **Evidence** menu downloads the original JSON. The only external links are optional references.

To recompute the decisions from the observations, run either command. Both produce JSON. The second uses the default 17:00 UTC cutoff.

```sh
npm run woo:decide -- --as-of 2024-07-31T12:00:00Z
npm run woo:decide
```

## Inspect the experiment

Read the [case guide](cases/woopayments/README.md) for the exact storefront checks, release hashes, original screenshots and instructions to reproduce the experiment using Archil credits. The [planner](cases/woopayments/planner.mjs) selects candidates and ranks verified outcomes. The [runner](cases/woopayments/live.mjs) creates the test store, runs the forks and cleans up resources.

The recorded run used official historical releases, WooCommerce sample data and three isolated Archil forks. The original store was still on 7.9.2 and passed all five checks after testing. The checks stop at the cart. No merchant site, checkout or payment was involved.

## License

[MIT](LICENSE) for Forkcast code. Upstream projects and sample assets retain their own licenses.
