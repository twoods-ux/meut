import { AsyncLocalStorage } from "node:async_hooks";

const trialWriteBypass = new AsyncLocalStorage<true>();

/** Billing webhooks, checkout customer create, and the trial cron may write while an org is read-only. */
export function withTrialWriteBypass<T>(fn: () => Promise<T>): Promise<T> {
  return trialWriteBypass.run(true, fn);
}

export function isTrialWriteBypassed(): boolean {
  return trialWriteBypass.getStore() === true;
}
