const { generateKeyPairSync } = require("node:crypto");

const fs = require("node:fs");
const path = require("node:path");

const keysDir = path.resolve(__dirname, "../keys");

const ecPrivateKeyPath = path.join(keysDir, "private.pem");
const ecPublicKeyPath = path.join(keysDir, "public.pem");

const otpPrivateKeyPath = path.join(keysDir, "otp-worker-private.pem");
const otpPublicKeyPath = path.join(keysDir, "otp-api-public.pem");

const force = process.argv.includes("--force");

function ensureKeyPair({ name, privatePath, publicPath, generate, label }) {
  const hasPrivate = fs.existsSync(privatePath);
  const hasPublic = fs.existsSync(publicPath);

  if (!force) {
    if (hasPrivate && hasPublic) {
      console.log(`Skipping ${name} key pair (already exists). Use --force to regenerate.`);
      return;
    }

    if (hasPrivate || hasPublic) {
      const present = hasPrivate ? privatePath : publicPath;
      const missing = hasPrivate ? publicPath : privatePath;
      console.error(
        `Incomplete ${name} key pair: found ${present}, missing ${missing}. Refusing to write; delete the partial file or use --force.`
      );
      process.exitCode = 1;
      return;
    }
  }

  const pair = generate();
  fs.writeFileSync(privatePath, pair.privateKey, { mode: 0o600 });
  fs.writeFileSync(publicPath, pair.publicKey, { mode: 0o644 });

  console.log(`${label} generated successfully.`);
  console.log(`Private key: ${privatePath}`);
  console.log(`Public key:  ${publicPath}`);
}

fs.mkdirSync(keysDir, { recursive: true });

ensureKeyPair({
  name: "ES256",
  label: "EC key pair",
  privatePath: ecPrivateKeyPath,
  publicPath: ecPublicKeyPath,
  generate: () =>
    generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
      privateKeyEncoding: { type: "sec1", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    }),
});

ensureKeyPair({
  name: "OTP",
  label: "OTP RSA-3072 key pair",
  privatePath: otpPrivateKeyPath,
  publicPath: otpPublicKeyPath,
  generate: () =>
    generateKeyPairSync("rsa", {
      modulusLength: 3072,
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" },
    }),
});