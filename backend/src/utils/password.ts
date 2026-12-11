import argon2, { type HashOptions } from "argon2";

const HASH_OPTIONS: HashOptions = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
};

export async function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, HASH_OPTIONS);
}
// $argon2id$v=19$m=19456,t=2,p=1$mHDw9WEHqx8NhBvFeFfF8w$j6YYwQMGVvMAvJA/N9C/elkN8nZSjKbRMoZb+6N9VLY


export async function verifyPassword(
  hash: string,
  password: string
): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
