import type { UdfErrorCode } from "../../types/udf";

export class UdfError extends Error {
  constructor(public code: UdfErrorCode, message: string) {
    super(message);
    this.name = "UdfError";
  }
}