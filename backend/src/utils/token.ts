import jwt from "jsonwebtoken";
import { env } from "@/config/env.js";
import { z } from "zod";
import crypto from "node:crypto";


type JwtPayload = {
  sub: string;
  sid?: string;
  iat?: number;
};
const JwtPayloadSchema = z.object({
    sub : z.uuidv4(),
    iat: z.number().int().optional(),
})
export function signJwt(
    payload: JwtPayload,
    expiresIn: jwt.SignOptions["expiresIn"] = "15m",
): string {
    try{
        JwtPayloadSchema.parse(payload);
        
        return jwt.sign(payload, env.JWT_SECRET, {
            algorithm: "ES256",
            expiresIn,
            issuer: "nexus-platform",
            audience: "nexus-platform",
        });
    }
    catch(error){
        throw new Error("Invalid JWT payload");
    }
}

export function verifyJwt<T>(token: string): T | null {
  try {
    return jwt.verify(token, env.JWT_PUBLIC_KEY, {
      algorithms: ["ES256"],
    }) as T;
  } catch (error) {
    return null;
  }
}


export function generateOpaqueRefreshToken(){
  return crypto.randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export function generateOTP(): string {
  return crypto.randomInt(0, 1_000_000)
    .toString()
    .padStart(6, "0");
}