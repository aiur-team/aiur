import {Invalid} from "./definition.mts";

export type VerificationReceipt = {head: string; tests: {command: string; passed: true}};

/**
 * A verification stage completes only with the head it verified and a passing test run.
 * A failed verification sends the stage back instead of completing it.
 */
export function verificationReceipt(output: unknown): VerificationReceipt {
  const {head, tests} = (output ?? {}) as Record<string, unknown>;
  const {command, passed} = (tests ?? {}) as Record<string, unknown>;
  if (typeof head !== "string" || !/^[0-9a-f]{40}$/.test(head)) {
    throw new Invalid("verification output needs the verified 40-character head SHA");
  }
  if (typeof command !== "string" || !command.trim() || command.length > 2_000) {
    throw new Invalid("verification output needs the test command that ran");
  }
  if (passed !== true) throw new Invalid("verification needs passing tests; send the stage back when they fail");
  return {head, tests: {command, passed}};
}
