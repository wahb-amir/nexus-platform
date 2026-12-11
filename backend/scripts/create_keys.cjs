
const {
  generateKeyPairSync,
} = require("node:crypto");

const fs = require("node:fs");
const path = require("node:path");

const keysDir = path.resolve(__dirname, "../keys");

const privateKeyPath = path.join(keysDir, "private.pem");
const publicKeyPath = path.join(keysDir, "public.pem");

const force = process.argv.includes("--force");


if (
  !force &&
  (fs.existsSync(privateKeyPath) || fs.existsSync(publicKeyPath))
) {
  console.error("Keys already exist. Use --force to regenerate them.");
  process.exit(1);
}

fs.mkdirSync(keysDir, { recursive: true });

const { privateKey, publicKey } = generateKeyPairSync("ec", {
  namedCurve: "prime256v1",

  privateKeyEncoding: {
    type: "sec1",
    format: "pem",
  },

  publicKeyEncoding: {
    type: "spki",
    format: "pem",
  },
});

fs.writeFileSync(privateKeyPath, privateKey, { mode: 0o600 });
fs.writeFileSync(publicKeyPath, publicKey, { mode: 0o644 });

console.log("EC key pair generated successfully.");
console.log(`Private key: ${privateKeyPath}`);
console.log(`Public key:  ${publicKeyPath}`);
