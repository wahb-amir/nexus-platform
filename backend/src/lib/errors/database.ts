type DatabaseError = Error & { code?: unknown };

export interface DatabaseErrorMessages {
  duplicate?: string;
  invalid?: string;
  unavailable?: string;
}

export const safeDatabaseErrorResponse = (
  error: unknown,
  messages: DatabaseErrorMessages = {},
): { statusCode: number; message: string } => {
  if (!(error instanceof Error)) {
    return { statusCode: 500, message: "Internal server error" };
  }

  const code =
    typeof (error as DatabaseError).code === "string"
      ? ((error as DatabaseError).code as string)
      : undefined;

  if (code === "23505") {
    return {
      statusCode: 409,
      message: messages.duplicate ?? "Duplicate database record",
    };
  }

  if (
    code?.startsWith("22") ||
    code === "23503" ||
    code === "23514" ||
    code === "P0001"
  ) {
    return {
      statusCode: 400,
      message: messages.invalid ?? "Invalid database request",
    };
  }

  if (
    code?.startsWith("08") ||
    code === "53300" ||
    code === "53400" ||
    code === "57P01" ||
    code === "57P02" ||
    code === "57P03"
  ) {
    return {
      statusCode: 503,
      message: messages.unavailable ?? "Service temporarily unavailable",
    };
  }

  return { statusCode: 500, message: "Internal server error" };
};
