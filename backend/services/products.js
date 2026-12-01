// Common programs Cyber Buddy can check for known vulnerabilities (R2, R5).
//
// The list lives in config/products.json. Each program has its NVD
// product name(s) (CPE vendor:product), used by the vulnerability check,
// and the other names people type for it, used to match what a user
// enters and to suggest names on the Add Software form (DR2).

const { products } = require("../config/products.json");

// "Google-Chrome " -> "googlechrome": ignore case, spaces and punctuation.
function normalize(text) {
  return String(text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function namesOf(product) {
  return [product.name, ...product.aliases];
}

const byName = new Map();
for (const product of products) {
  for (const name of [product.id, ...namesOf(product)]) {
    byName.set(normalize(name), product);
  }
}

/*
 * The listed program a typed or detected name refers to, or null.
 * findProduct("google chrome") -> the Google Chrome entry
 */
function findProduct(name) {
  const key = normalize(name);
  return key ? byName.get(key) || null : null;
}

function getProduct(id) {
  return products.find(product => product.id === id) || null;
}

function summary(product) {
  return { id: product.id, name: product.name, vendor: product.vendor };
}

/*
 * Suggestions for the Add Software form, best matches first:
 * names that start with the text, then names that contain it.
 * Empty text returns the list in alphabetical order.
 */
function searchProducts(text, limit = 10) {
  const query = normalize(text);
  const sorted = [...products].sort((a, b) => a.name.localeCompare(b.name));

  if (!query) {
    return sorted.slice(0, limit).map(summary);
  }

  const ranked = [];
  for (const product of sorted) {
    const names = [...namesOf(product), product.vendor].map(normalize);
    if (names.some(name => name.startsWith(query))) {
      ranked.push({ product, rank: 0 });
    } else if (names.some(name => name.includes(query))) {
      ranked.push({ product, rank: 1 });
    }
  }

  return ranked
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(item => summary(item.product));
}

module.exports = { products, findProduct, getProduct, searchProducts, normalize };
