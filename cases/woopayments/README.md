# Forkcast · Can we upgrade WooPayments and keep PayPal?

[Recorded run](recorded/evidence.json) · [Public incident #9195](https://github.com/Automattic/woocommerce-payments/issues/9195) · [Archil Holiday Hackathon](https://archil.com/holiday-hackathon)

A store works on WooPayments 7.9.2. Its owner wants to move to the 8.0 series, keep PayPal Payments active and let shoppers browse and add items to their cart. **Which direct upgrade meets all three goals?**

Forkcast finds candidate releases, tries each on a separate [Archil](https://archil.com) sandbox fork and returns a plan for review. It can also advise waiting. A plan never changes a live store.

![Three parallel trials from 7.9.2. Only the direct upgrade to 8.0.1 passed all five checks with PayPal active.](visuals/Paths-EN.png)

## The answer changed during July 31, 2024

- **12:00 UTC · Stay on 7.9.2.** [8.0.0](https://github.com/Automattic/woocommerce-payments/releases/tag/8.0.0) was published at 11:45 UTC. With PayPal active, every request returned HTTP 500. With PayPal disabled, all five checks passed, but the store lost a required plugin. [Inspect the noon decision](recorded/decision-early.json).
- **17:00 UTC · Review the direct upgrade from 7.9.2 to 8.0.1.** [8.0.1](https://github.com/Automattic/woocommerce-payments/releases/tag/8.0.1) appeared at 16:51 UTC. It passed the same five checks with PayPal Payments 2.8.2 and WooCommerce 9.1.4 still enabled. Only WooPayments would change. [Inspect the proposed change](recorded/decision-latest.json).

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

## What happened on Archil

1. **Read the working store.** The host created a Debian sandbox and verified six upstream archives using [the release lock](sources.json). Outbound network access was blocked before the historical site started. Forkcast read plugin headers and the activation list in MariaDB, then tested WordPress 6.6.1 with WooCommerce 9.1.4, WooPayments 7.9.2 and PayPal Payments 2.8.2. It imported the Beanie from WooCommerce's sample data.
2. **Find candidates.** [The planner](planner.mjs) filters [a saved GitHub release feed](catalog.json) using [the upgrade goal](goal.json). It keeps newer stable 8.0.x releases available by the cutoff, checks their archive metadata and adds one diagnostic trial with PayPal disabled. The catalog covers July 15–31, 2024. The release notes and the known failure signature do not determine the winner.
3. **Test independent copies.** After stopping PHP and MariaDB, Forkcast hashed the site files and the store database's table files. The host called `base.fork()` three times in parallel. Each sandbox verified the same starting fingerprint and blocked outbound traffic. The runner checked the installed plugin against its official ZIP, started a new guest session and ran the same checks in each copy.
4. **Recommend or wait.** The original sandbox was rechecked after the trials. A candidate needs the right starting state, package and isolation, unchanged required plugins, matching behavior and no PHP fatal error. The control is always excluded. The highest qualifying version is proposed for review. If none qualify, the change list is empty. There is no deploy step.

### What a passing result covers

1. The storefront opens with the Shop heading.
2. The Beanie product page contains the expected SKU and add-to-cart button.
3. The Store API lists `woo-beanie` for USD 18.00.
4. Adding the Beanie returns a confirmation.
5. The same guest session's cart contains one Beanie and totals USD 18.00.

All five requests must also return HTTP 200. Chromium recorded page images separately. Compare the [initial product](recorded/baseline.png), [A's error](recorded/f1.png), [B without PayPal](recorded/f2.png) and [C with PayPal](recorded/f3.png). Check the [initial cart](recorded/baseline-cart.png), [C's cart](recorded/f3-cart.png) and [the original after all trials](recorded/source-cart.png).

### Evidence and scope

[An affected user](https://github.com/woocommerce/woocommerce-paypal-payments/issues/2481#issuecomment-2260775667) described the outage. The 8.0.0 trial with PayPal reproduced the undefined `wc_terms_and_conditions_page_id()` function at `ppcp-blocks/extensions.php:47` from [the report](https://github.com/Automattic/woocommerce-payments/issues/9195). See also the [maintainers' investigation](https://github.com/Automattic/woocommerce-payments/issues/9196) and [upstream change #9200](https://github.com/Automattic/woocommerce-payments/pull/9200).

Run `fc-wp-20261213092243-03053` on December 13, 2026 used `aws-us-east-1`. The decision took 87.29 seconds including setup. The starting sandbox still ran 7.9.2 and passed all five checks. Cleanup reported zero remaining sandboxes out of four. [The verifier](verify.mjs) checks the recorded inputs, timeline, fingerprints and nine PNGs, then recomputes both decisions. Hash comparisons check consistency with this recording. They are not a provider signature.

This prototype rebuilds a specific installation from public software and sample data. It does not import a merchant site or test checkout, PayPal connectivity, payments, webhooks or order processing. A passing path needs further validation for a real store. No merchant data, payment accounts, OpenAI credentials or AI judgments were involved in this case.

## Reproduce on Archil

**A fresh run uses Archil credits.** Use a host with Node.js, npm and `tar`. Provide `ARCHIL_API_KEY` in the host environment or a private, untracked `.env` file. The default `ARCHIL_REGION` is `aws-us-east-1`. The host uploads the experiment files and keeps the key outside the sandboxes.

```sh
npm ci --ignore-scripts
npm run woo:live
```

The runner needs Archil sandbox access with network controls and access to Debian packages and the public release downloads during provisioning. If the archives are already cached, `FORKCAST_RELEASES` can point to the directory containing the six named files. Each is verified before use. Run the provisioning scripts only through the sandbox launcher.

Use the printed directory in place of `runs/RUN_ID`. A successful run writes a fresh `evidence.json`, decisions and PNGs. Inspect the final cleanup event. A failed run may leave `partial.json` and no replayable decision.

```sh
npm run woo:decide -- --dir runs/RUN_ID
npm run woo:replay -- --dir runs/RUN_ID --out runs/RUN_ID
```

To check the historical catalog against GitHub independently, run `python3 cases/woopayments/catalog.py` with Python 3 and curl. Review any upstream changes before comparing them to the saved catalog. The replay uses pinned inputs so newer releases cannot appear in the past.

Forkcast code is MIT licensed. Upstream projects and their sample assets retain their respective licenses.
