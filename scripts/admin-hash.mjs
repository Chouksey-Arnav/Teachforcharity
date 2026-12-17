#!/usr/bin/env node
// Makes a value for ADMIN_PASSWORD_HASH. Most deployments can simply set
// ADMIN_PASSWORD (the password itself) on Vercel instead; use this only if you'd
// rather Vercel never stores the password. ADMIN_PASSWORD wins if both are set. The password is read from the prompt
// (not the command line, so it stays out of your shell history) and never stored.
//
//   npm run admin:hash
//
// Paste the printed line into Vercel as ADMIN_PASSWORD_HASH (Production), then redeploy.
import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline";

const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
rl._writeToOutput = (s) => {
  if (s.includes("password")) process.stderr.write(s);
};
rl.question("New admin password (hidden): ", (pw) => {
  rl.close();
  process.stderr.write("\n");
  pw = pw.normalize("NFKC");
  if (pw.length < 12) {
    console.error("Use at least 12 characters. A long random passphrase is best: the repository is public.");
    process.exit(1);
  }
  const N = 32768, r = 8, p = 1;
  const salt = randomBytes(16);
  const h = scryptSync(pw, salt, 32, { N, r, p, maxmem: 128 * N * r * 2 });
  console.log(`scrypt$${N}$${r}$${p}$${salt.toString("base64url")}$${h.toString("base64url")}`);
});
