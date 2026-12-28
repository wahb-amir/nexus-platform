import { LRUCache } from "lru-cache";
import {
  CompiledValidator,
  compileValidationSchema,
} from "@/module/contact/validation/compile-schema.js";
import {
  loadFormVersion,
  LoadFormVersionResult,
} from "@/module/contact/contact.repository.js";

export type EnabledFormVersion = Extract<
  LoadFormVersionResult,
  { enabled: true }
>;

export interface CachedFormValidator {
  formId: string;
  productId: string;
  formVersionId: string;
  isActive: boolean;
  enabled: true;
  validator: CompiledValidator;
}

const validatorCache = new LRUCache<string, CachedFormValidator>({ max: 1000 });
const inFlight = new Map<string, Promise<CachedFormValidator>>();
const cacheGenerations = new Map<string, number>();

export async function getValidator(
  formVersionId: string,
): Promise<CachedFormValidator> {
  // 1. Hot path: already compiled in memory with metadata
  const cached = validatorCache.get(formVersionId);
  if (cached) return cached;

  // 2. Cold burst: another request is already fetching this version
  const existing = inFlight.get(formVersionId);
  if (existing) return existing;

  // 3. First request: fetch once, compile once, share the result
  const generation = cacheGenerations.get(formVersionId) ?? 0;
  const promise = (async (): Promise<CachedFormValidator> => {
    const version = await loadFormVersion(formVersionId);
    if (!version) {
      throw new Error(`Form version ${formVersionId} not found`);
    }
    if (!version.enabled) {
      throw new Error(
        `Form version ${formVersionId} is disabled (formId=${version.formId}, productId=${version.productId})`,
      );
    }

    const entry: CachedFormValidator = {
      formId: version.formId,
      productId: version.productId,
      formVersionId: version.formVersionId,
      isActive: version.isActive,
      enabled: true,
      validator: compileValidationSchema(version.definition),
    };

    if ((cacheGenerations.get(formVersionId) ?? 0) === generation) {
      validatorCache.set(formVersionId, entry);
    }
    return entry;
  })().finally(() => {
    if (inFlight.get(formVersionId) === promise) {
      inFlight.delete(formVersionId);
    }
  });

  inFlight.set(formVersionId, promise);
  return promise;
}

export function invalidateValidatorCache(formVersionId: string): void {
  validatorCache.delete(formVersionId);
  cacheGenerations.set(
    formVersionId,
    (cacheGenerations.get(formVersionId) ?? 0) + 1,
  );
  inFlight.delete(formVersionId);
}
