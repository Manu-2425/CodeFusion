// Downloads known vulnerabilities from the NVD for the programs in
// config/products.json, so scores are ready before anyone opens the app.
//
//   npm run nvd-sync                  programs older than a day
//   npm run nvd-sync -- --force       every program
//   npm run nvd-sync -- chrome zoom   only these programs (by id)
//
// Without NVD_API_KEY in .env this takes several minutes (NVD rate limit).
// It also marks existing software rows that are listed programs as
// "verified", for software added before the NVD check existed.

const pool = require("../db");
const { products, getProduct, findProduct } = require("../services/products");
const nvd = require("../services/nvd");

async function markExistingSoftware() {
  const result = await pool.query(
    "SELECT software_id, name FROM software WHERE deleted_at IS NULL AND match_status = 'unverified'"
  );
  let marked = 0;
  for (const row of result.rows) {
    const product = findProduct(row.name);
    if (!product) continue;
    await pool.query(
      "UPDATE software SET match_status = 'verified', cpe_name = $2 WHERE software_id = $1",
      [row.software_id, `cpe:2.3:a:${product.cpes[0]}`]
    );
    marked += 1;
  }
  return marked;
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes("--force");
  const ids = args.filter(arg => !arg.startsWith("--"));

  const unknown = ids.filter(id => !getProduct(id));
  if (unknown.length > 0) {
    console.error(`Unknown program id: ${unknown.join(", ")}. See config/products.json.`);
    process.exitCode = 1;
    return;
  }

  const store = nvd.createStore(pool);
  const selected = ids.length > 0 ? ids.map(getProduct) : products;
  if (!process.env.NVD_API_KEY) {
    console.log("No NVD_API_KEY set: downloads are slower (NVD rate limit).");
  }

  let failed = 0;
  for (const [index, product] of selected.entries()) {
    const label = `[${index + 1}/${selected.length}] ${product.name}`;
    const state = await store.getState(product.id);
    if (!force && nvd.isFresh(state)) {
      console.log(`${label}: up to date`);
      continue;
    }

    const result = await nvd.syncProduct(product, { store });
    if (result.ok) {
      console.log(`${label}: ${result.count} known vulnerabilities`);
    } else {
      failed += 1;
      console.log(`${label}: failed (${result.error})`);
    }
  }

  const marked = await markExistingSoftware();
  console.log(`Marked ${marked} existing software entries as listed programs.`);
  if (failed > 0) {
    console.log(`${failed} program(s) failed. Run again later; old data is kept.`);
    process.exitCode = 1;
  }
}

main()
  .catch(error => {
    console.error("NVD sync failed:", error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
