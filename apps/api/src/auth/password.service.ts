import { Injectable } from "@nestjs/common";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const SCRYPT_N = 16_384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LENGTH = 64;
const SALT_BYTES = 16;

const DUMMY_SALT_HEX = "00112233445566778899aabbccddeeff";
const DUMMY_HASH_HEX = "0".repeat(KEY_LENGTH * 2);

function deriveKey(
  password: string,
  saltHex: string,
  cost: number,
  blockSize: number,
  parallelization: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      Buffer.from(saltHex, "hex"),
      KEY_LENGTH,
      { N: cost, r: blockSize, p: parallelization },
      (err, derived) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(derived);
      },
    );
  });
}

@Injectable()
export class PasswordService {
  async hash(password: string): Promise<string> {
    const saltHex = randomBytes(SALT_BYTES).toString("hex");
    const derived = await deriveKey(
      password,
      saltHex,
      SCRYPT_N,
      SCRYPT_R,
      SCRYPT_P,
    );
    return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${saltHex}$${derived.toString("hex")}`;
  }

  async verify(password: string, storedHash: string): Promise<boolean> {
    const parts = storedHash.split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") {
      return false;
    }

    const cost = Number(parts[1]);
    const blockSize = Number(parts[2]);
    const parallelization = Number(parts[3]);
    const saltHex = parts[4];
    const expectedHex = parts[5];

    if (
      !Number.isInteger(cost) ||
      !Number.isInteger(blockSize) ||
      !Number.isInteger(parallelization) ||
      !saltHex ||
      !expectedHex
    ) {
      return false;
    }

    const derived = await deriveKey(
      password,
      saltHex,
      cost,
      blockSize,
      parallelization,
    );
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) {
      return false;
    }
    return timingSafeEqual(derived, expected);
  }

  async verifyDummy(password: string): Promise<void> {
    await this.verify(
      password,
      `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${DUMMY_SALT_HEX}$${DUMMY_HASH_HEX}`,
    );
  }
}
