const test = require("node:test");
const assert = require("node:assert/strict");
const {
  products,
  findProduct,
  getProduct,
  searchProducts,
  normalize
} = require("../services/products");

test("Every listed program has a unique id and valid NVD names", () => {
  const ids = new Set();
  for (const product of products) {
    assert.ok(!ids.has(product.id), `duplicate id ${product.id}`);
    ids.add(product.id);
    assert.ok(product.name && product.vendor, product.id);
    assert.ok(Array.isArray(product.aliases), product.id);
    assert.ok(product.cpes.length > 0, product.id);
    for (const cpe of product.cpes) {
      assert.match(cpe, /^[a-z0-9_.\-]+:[a-z0-9_.\-]+$/, `${product.id}: ${cpe}`);
    }
  }
  assert.ok(products.length >= 20);
});

test("No two programs share a name or alias", () => {
  const seen = new Map();
  for (const product of products) {
    for (const name of [product.id, product.name, ...product.aliases]) {
      const key = normalize(name);
      assert.ok(!seen.has(key) || seen.get(key) === product.id, `${name} is used twice`);
      seen.set(key, product.id);
    }
  }
});

test("Typed and detected names find the right program", () => {
  assert.equal(findProduct("Google Chrome").id, "chrome");
  assert.equal(findProduct("  google chrome ").id, "chrome");
  assert.equal(findProduct("Chrome").id, "chrome");
  assert.equal(findProduct("Microsoft Edge").id, "edge");
  assert.equal(findProduct("VS Code").id, "vscode");
  assert.equal(findProduct("7zip").id, "7zip");
  assert.equal(findProduct("Node.js").id, "nodejs");
});

test("Unknown or empty names are not guessed", () => {
  assert.equal(findProduct("My Homework App"), null);
  assert.equal(findProduct("Chrom"), null);
  assert.equal(findProduct(""), null);
  assert.equal(findProduct(undefined), null);
});

test("Search puts names that start with the text first", () => {
  const results = searchProducts("chr");
  assert.equal(results[0].id, "chrome");
  assert.deepEqual(Object.keys(results[0]).sort(), ["id", "name", "vendor"]);

  const micro = searchProducts("microsoft").map(item => item.id);
  assert.deepEqual(micro.sort(), ["edge", "teams", "vscode"]);
});

test("Search also matches inside names and respects the limit", () => {
  assert.ok(searchProducts("office").some(item => item.id === "libreoffice"));
  assert.equal(searchProducts("", 5).length, 5);
  assert.equal(searchProducts("zzzz").length, 0);
});

test("Programs can be looked up by id", () => {
  assert.equal(getProduct("vlc").name, "VLC media player");
  assert.equal(getProduct("nope"), null);
});
