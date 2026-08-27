import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

const SHOPIFY_URL =
  "https://shopify.dev/docs/api/webhooks/latest?reference=toml";

const OUTPUT_DIR = path.resolve("shopify-webhook-payloads");

await fs.mkdir(OUTPUT_DIR, { recursive: true });

const browser = await chromium.launch({
  headless: process.env.HEADLESS !== "false",
});

const page = await browser.newPage({
  viewport: {
    width: 1600,
    height: 1000,
  },
});

console.log("Opening Shopify webhook documentation...");

await page.goto(SHOPIFY_URL, {
  waitUntil: "domcontentloaded",
  timeout: 120_000,
});

// Give Shopify's React application time to render.
await page.waitForTimeout(3000);

/*
 * Make sure "Configuration file" is selected.
 */
const configurationTab = page.getByRole("tab", {
  name: /configuration file/i,
});

if (await configurationTab.count()) {
  const tab = configurationTab.first();

  const selected = await tab.getAttribute("aria-selected");

  if (selected !== "true") {
    console.log("Selecting Configuration file tab...");
    await tab.click();
    await page.waitForTimeout(1500);
  }
}

/*
 * Scroll through the entire page.
 *
 * This is useful if Shopify lazily renders any of the documentation.
 */
console.log("Scrolling through page...");

await page.evaluate(async () => {
  await new Promise((resolve) => {
    let lastHeight = 0;
    let unchangedCount = 0;

    const timer = setInterval(() => {
      window.scrollBy(0, 1000);

      const currentHeight = document.documentElement.scrollHeight;

      if (currentHeight === lastHeight) {
        unchangedCount++;
      } else {
        unchangedCount = 0;
        lastHeight = currentHeight;
      }

      if (
        window.scrollY + window.innerHeight >= currentHeight ||
        unchangedCount > 10
      ) {
        clearInterval(timer);
        resolve();
      }
    }, 100);
  });
});

await page.waitForTimeout(1500);

/*
 * Shopify renders payload headings similar to:
 *
 *   app_purchases_one_time/update: Sample Payload
 *
 * Find every one of those headings and then locate the next <pre>
 * containing the JSON payload.
 */
console.log("Finding webhook sample payloads...");

const discoveredPayloads = await page.evaluate(() => {
  const headings = Array.from(
    document.querySelectorAll("h1, h2, h3, h4, h5, h6"),
  ).filter((element) => {
    const text = element.textContent?.trim() ?? "";

    return /:\s*Sample Payload\s*$/i.test(text);
  });

  return headings
    .map((heading) => {
      const headingText = heading.textContent?.trim() ?? "";

      const topic = headingText
        .replace(/:\s*Sample Payload\s*$/i, "")
        .trim();

      /*
       * Find the first <pre> after this heading.
       */
      const pre = document.evaluate(
        "following::pre[1]",
        heading,
        null,
        XPathResult.FIRST_ORDERED_NODE_TYPE,
        null,
      ).singleNodeValue;

      if (!pre) {
        return null;
      }

      /*
       * Shopify sometimes has a <code> inside the <pre>.
       */
      const code = pre.querySelector("code") ?? pre;

      const payload = code.textContent?.trim();

      if (!payload) {
        return null;
      }

      return {
        topic,
        payload,
      };
    })
    .filter(Boolean);
});

/*
 * The currently selected webhook can appear twice:
 *
 * 1. As the main payload on the right
 * 2. Again inside the Examples section
 *
 * Deduplicate by topic.
 */
const payloads = new Map();

for (const item of discoveredPayloads) {
  if (!payloads.has(item.topic)) {
    payloads.set(item.topic, item.payload);
  }
}

console.log(`Found ${payloads.size} unique webhook topics.`);

const manifest = [];

const combinedPayloads = {};

const failedToParse = [];

/*
 * Make filenames safe while retaining Shopify's topic structure.
 *
 * orders/create
 *
 * becomes:
 *
 * shopify-webhook-payloads/orders/create.json
 */
function safeFilename(value) {
  return value.replace(/[^a-zA-Z0-9_.-]/g, "_");
}

for (const [topic, rawPayload] of payloads) {
  const parts = topic.split("/").map(safeFilename);

  const filename = `${parts.pop()}.json`;

  const directory = path.join(OUTPUT_DIR, ...parts);

  await fs.mkdir(directory, {
    recursive: true,
  });

  const outputPath = path.join(directory, filename);

  let parsedPayload;

  try {
    parsedPayload = JSON.parse(rawPayload);
  } catch (error) {
    failedToParse.push(topic);

    /*
     * Don't lose the payload if Shopify changes the code block
     * formatting. Save the raw text instead.
     */
    parsedPayload = rawPayload;
  }

  let output;

  if (typeof parsedPayload === "string") {
    output = `${parsedPayload}\n`;
  } else {
    output = `${JSON.stringify(parsedPayload, null, 2)}\n`;
  }

  await fs.writeFile(outputPath, output, "utf8");

  combinedPayloads[topic] = parsedPayload;

  manifest.push({
    topic,
    file: path.relative(OUTPUT_DIR, outputPath),
  });

  console.log(`✓ ${topic}`);
}

/*
 * One large file containing every webhook payload.
 */
await fs.writeFile(
  path.join(OUTPUT_DIR, "all-payloads.json"),
  `${JSON.stringify(combinedPayloads, null, 2)}\n`,
  "utf8",
);

/*
 * A small index showing where every topic was written.
 */
await fs.writeFile(
  path.join(OUTPUT_DIR, "manifest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  "utf8",
);

await browser.close();

console.log("");
console.log("==========================================");
console.log("Finished");
console.log("==========================================");
console.log(`Payloads: ${payloads.size}`);
console.log(`Directory: ${OUTPUT_DIR}`);
console.log("");

if (failedToParse.length) {
  console.warn(
    `WARNING: ${failedToParse.length} payload(s) were not valid JSON:`,
  );

  for (const topic of failedToParse) {
    console.warn(`  - ${topic}`);
  }
}
